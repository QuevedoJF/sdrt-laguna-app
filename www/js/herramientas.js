/* =========================================================================
   SDRT · Herramientas de laboratorio
   1. Calculadora química (conductividad, SDT, pH, diluciones, patrones)
   2. Comparación estadística de dos periodos con interpretación química
   3. Historial de calibraciones y verificaciones con patrón (deriva del sensor)
   ========================================================================= */
(function (S) {
  "use strict";
  const U = S.u, h = U.h;
  const T = (S.herramientas = {});
  const $ = (s) => document.querySelector(s);
  const cfg = () => S.config();
  const nomS = (s) => cfg().canales[s].nombre || `Sistema ${s}`;
  const num = (el) => { const v = parseFloat(String(($(el) || {}).value || "").replace(",", ".")); return isFinite(v) ? v : null; };
  const aLocal = (t) => new Date(t - new Date(t).getTimezoneOffset() * 60e3).toISOString().slice(0, 16);

  /* ======================= Estadística ======================= */
  function lgamma(x) {
    const c = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
    let y = x, t = x + 5.5; t -= (x + 0.5) * Math.log(t);
    let s = 1.000000000190015;
    for (const k of c) s += k / ++y;
    return -t + Math.log((2.5066282746310005 * s) / x);
  }
  function betacf(a, b, x) {
    let qab = a + b, qap = a + 1, qam = a - 1, c = 1, d = 1 - (qab * x) / qap;
    if (Math.abs(d) < 1e-30) d = 1e-30;
    d = 1 / d; let hh = d;
    for (let m = 1; m <= 200; m++) {
      const m2 = 2 * m;
      let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
      d = 1 + aa * d; if (Math.abs(d) < 1e-30) d = 1e-30; c = 1 + aa / c; if (Math.abs(c) < 1e-30) c = 1e-30; d = 1 / d; hh *= d * c;
      aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
      d = 1 + aa * d; if (Math.abs(d) < 1e-30) d = 1e-30; c = 1 + aa / c; if (Math.abs(c) < 1e-30) c = 1e-30; d = 1 / d;
      const del = d * c; hh *= del;
      if (Math.abs(del - 1) < 3e-12) break;
    }
    return hh;
  }
  function ibeta(x, a, b) {
    if (x <= 0) return 0; if (x >= 1) return 1;
    const bt = Math.exp(lgamma(a + b) - lgamma(a) - lgamma(b) + a * Math.log(x) + b * Math.log(1 - x));
    return x < (a + 1) / (a + b + 2) ? (bt * betacf(a, b, x)) / a : 1 - (bt * betacf(b, a, 1 - x)) / b;
  }
  const pT = (t, gl) => (gl > 0 && isFinite(t) ? ibeta(gl / (gl + t * t), gl / 2, 0.5) : NaN);   // bilateral
  const fiNormal = (z) => { const t = 1 / (1 + 0.2316419 * Math.abs(z)), d = 0.3989423 * Math.exp((-z * z) / 2);
    const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return z > 0 ? 1 - p : p; };
  function desc(v) {
    const n = v.length, m = v.reduce((a, b) => a + b, 0) / n;
    const varz = n > 1 ? v.reduce((a, b) => a + (b - m) ** 2, 0) / (n - 1) : 0;
    const o = [...v].sort((a, b) => a - b);
    const med = n % 2 ? o[(n - 1) / 2] : (o[n / 2 - 1] + o[n / 2]) / 2;
    return { n, media: m, de: Math.sqrt(varz), varz, mediana: med, min: o[0], max: o[n - 1] };
  }
  // Autocorrelación de orden 1: las lecturas seguidas no son independientes → n efectivo menor
  function rho1(v) {
    const n = v.length; if (n < 3) return 0;
    const m = v.reduce((a, b) => a + b, 0) / n;
    let num = 0, den = 0;
    for (let i = 0; i < n; i++) { den += (v[i] - m) ** 2; if (i) num += (v[i] - m) * (v[i - 1] - m); }
    return den ? Math.max(0, Math.min(0.99, num / den)) : 0;
  }
  function welch(a, b) {
    const ta = a.varz / a.n + b.varz / b.n;
    const t = (b.media - a.media) / Math.sqrt(ta || 1e-12);
    const gl = ta ** 2 / ((a.varz / a.n) ** 2 / Math.max(1, a.n - 1) + (b.varz / b.n) ** 2 / Math.max(1, b.n - 1) || 1e-12);
    return { t, gl, p: pT(t, gl) };
  }
  function mannWhitney(x, y) {
    const todos = x.map((v) => [v, 0]).concat(y.map((v) => [v, 1])).sort((p, q) => p[0] - q[0]);
    const rangos = new Array(todos.length);
    let ties = 0;
    for (let i = 0; i < todos.length;) {
      let j = i; while (j + 1 < todos.length && todos[j + 1][0] === todos[i][0]) j++;
      const r = (i + j + 2) / 2; for (let k = i; k <= j; k++) rangos[k] = r;
      const tt = j - i + 1; ties += tt ** 3 - tt; i = j + 1;
    }
    const n1 = x.length, n2 = y.length, N = n1 + n2;
    const R1 = todos.reduce((a, p, i) => a + (p[1] === 0 ? rangos[i] : 0), 0);
    const U1 = R1 - (n1 * (n1 + 1)) / 2;
    const mu = (n1 * n2) / 2, sd = Math.sqrt(((n1 * n2) / 12) * (N + 1 - ties / (N * (N - 1))));
    const z = sd ? (U1 - mu) / sd : 0;
    return { U: U1, z, p: 2 * (1 - fiNormal(Math.abs(z))) };
  }
  // Número con 4 cifras significativas, sin ceros sobrantes
  const fmtN = (x) => { if (!isFinite(x)) return "—"; const a = Math.abs(x); const d = a === 0 ? 0 : Math.max(0, Math.min(6, 3 - Math.floor(Math.log10(a)))); return Number(x.toFixed(d)).toLocaleString("es-MX", { maximumFractionDigits: d }); };
  const SUP = { "-": "⁻", 0: "⁰", 1: "¹", 2: "²", 3: "³", 4: "⁴", 5: "⁵", 6: "⁶", 7: "⁷", 8: "⁸", 9: "⁹" };
  const fmtP = (p) => (!isFinite(p) ? "—" : p < 0.001 ? "< 0.001" : U.fmt(p, 3));

  /* ======================= 2. Comparar dos periodos ======================= */
  const VARS_CMP = ["ce", "ph", "turb", "nivel"];
  function presetPeriodos(p) {
    const ahora = Date.now(), hoy0 = new Date(); hoy0.setHours(0, 0, 0, 0);
    const d = 864e5;
    const set = (a0, a1, b0, b1, ea, eb) => { $("#cmp-a0").value = aLocal(a0); $("#cmp-a1").value = aLocal(a1); $("#cmp-b0").value = aLocal(b0); $("#cmp-b1").value = aLocal(b1); $("#cmp-ea").value = ea; $("#cmp-eb").value = eb; };
    if (p === "dias") set(hoy0 - d, +hoy0, +hoy0, ahora, "Ayer", "Hoy");
    if (p === "semanas") set(hoy0 - 13 * d, hoy0 - 6 * d, hoy0 - 6 * d, ahora, "Semana anterior", "Últimos 7 días");
    if (p === "horas") set(ahora - 6 * 3600e3, ahora - 3 * 3600e3, ahora - 3 * 3600e3, ahora, "Hace 6 a 3 h", "Últimas 3 h");
    const hoy = new Date(), Y = hoy.getFullYear(), M = hoy.getMonth();
    const fecha = (y, m, dd = 1) => new Date(y, m, dd).getTime();
    const haceUnAnio = (t) => { const x = new Date(t); x.setFullYear(x.getFullYear() - 1); return x.getTime(); };
    const nomMes = (t) => new Date(t).toLocaleDateString("es-MX", { month: "long", year: "numeric" });
    if (p === "meses") set(fecha(Y, M - 1), fecha(Y, M), fecha(Y, M), ahora, nomMes(fecha(Y, M - 1)), nomMes(fecha(Y, M)));
    if (p === "anio") { const b0 = fecha(Y, M); set(haceUnAnio(b0), haceUnAnio(ahora), b0, ahora, `${nomMes(haceUnAnio(b0))} (mismas fechas)`, nomMes(b0)); }
    if (p === "30anio") { const b0 = ahora - 30 * d; set(haceUnAnio(b0), haceUnAnio(ahora), b0, ahora, "Mismos 30 días del año pasado", "Últimos 30 días"); }
    // Tabasco: secas de marzo a mayo, lluvias de junio a octubre. Se usa el año más reciente con lluvias ya iniciadas.
    if (p === "temporadas") { const y = M >= 5 ? Y : Y - 1; set(fecha(y, 2), fecha(y, 5), fecha(y, 5), Math.min(ahora, fecha(y, 10)), `Secas ${y} (mar–may)`, `Lluvias ${y} (jun–oct)`); }
  }
  async function obtenerPeriodo(s, a, b) {
    const E = S.app.estado;
    // Periodos largos (temporadas, meses): promedios de 10 min, para descargar mucho más rápido
    const modo = (b - a) / 864e5 > 14 ? "p10" : S.resolverModo("auto", a, b);
    const d = await S.ts.obtener(s, a, b, modo, { creado: E.meta[s] && E.meta[s].creado });
    return { filas: d.filas, modo };
  }
  /** Compara dos series de un parámetro: Welch (con n efectivo por autocorrelación), Mann-Whitney y d de Cohen.
      Devuelve null si alguna tiene menos de 5 lecturas. La usa también el informe PDF (comparación por temporada). */
  T.compararSeries = function (k, va, vb) {
    if (va.length < 5 || vb.length < 5) return null;
    const da = desc(va), db = desc(vb);
    // Corrección por autocorrelación: n efectivo = n (1 − ρ) / (1 + ρ)
    const ra = rho1(va), rb = rho1(vb);
    const neA = Math.max(2, (da.n * (1 - ra)) / (1 + ra)), neB = Math.max(2, (db.n * (1 - rb)) / (1 + rb));
    const w = welch(da, db), wEf = welch({ ...da, n: neA }, { ...db, n: neB });
    const mw = mannWhitney(va, vb);
    const dif = db.media - da.media, pct = da.media ? (100 * dif) / Math.abs(da.media) : null;
    const dCohen = dif / Math.sqrt(((da.n - 1) * da.varz + (db.n - 1) * db.varz) / Math.max(1, da.n + db.n - 2) || 1e-12);
    return { k, da, db, dif, pct, w, wEf, mw, dCohen, neA, neB, sig: wEf.p < 0.05 };
  };
  let ultimaComparacion = null;
  async function comparar() {
    const out = $("#cmp-res"), s = Number($("#cmp-sis").value);
    const a0 = Date.parse($("#cmp-a0").value), a1 = Date.parse($("#cmp-a1").value), b0 = Date.parse($("#cmp-b0").value), b1 = Date.parse($("#cmp-b1").value);
    if (![a0, a1, b0, b1].every(isFinite) || a1 <= a0 || b1 <= b0) { out.replaceChildren(h("p", { class: "resultado mal" }, "Revise las fechas: cada periodo debe tener inicio y fin, y el fin debe ser posterior al inicio.")); return; }
    const E = S.app.estado, creado = E.meta[s] && E.meta[s].creado;
    if (creado && Math.min(a1, b1) <= creado) {
      out.replaceChildren(h("p", { class: "resultado mal" }, `El canal de ${nomS(s)} empezó a registrar datos el ${U.fecha(creado)}: uno de los periodos termina antes de esa fecha, así que no hay lecturas que comparar. Las comparaciones contra el año pasado o entre temporadas estarán disponibles cuando el equipo lleve ese tiempo midiendo.`));
      return;
    }
    out.replaceChildren(h("p", { class: "nota" }, (Math.max(a1 - a0, b1 - b0) > 14 * 864e5 ? "Descargando promedios de 10 min de ThingSpeak (periodo largo, puede tardar)…" : "Descargando datos de ThingSpeak…")));
    $("#cmp-pdf").hidden = true;
    let A, B;
    try { [A, B] = await Promise.all([obtenerPeriodo(s, a0, a1), obtenerPeriodo(s, b0, b1)]); }
    catch (e) { out.replaceChildren(h("p", { class: "resultado mal" }, `No se pudieron descargar los datos: ${e.message}`)); return; }
    const ea = $("#cmp-ea").value.trim() || "Periodo A", eb = $("#cmp-eb").value.trim() || "Periodo B";
    const res = [];
    for (const k of VARS_CMP) {
      // La conductividad por debajo del mínimo válido es "sonda fuera del agua": no es una medición del agua
      // Sin lecturas anómalas: CE "sonda fuera del agua", pH imposible, turbidez de sensor desconectado
      const valida = (x) => x != null && !S.motivoImposible(k, x, cfg());
      const va = A.filas.map((f) => f[k]).filter(valida), vb = B.filas.map((f) => f[k]).filter(valida);
      const excl = k === "ce" ? A.filas.filter((f) => f.ce != null && !valida(f.ce)).length + B.filas.filter((f) => f.ce != null && !valida(f.ce)).length : 0;
      const r = T.compararSeries(k, va, vb);
      if (r) res.push({ ...r, excl });
    }
    ultimaComparacion = { s, ea, eb, a0, a1, b0, b1, res, modoA: A.modo, modoB: B.modo };
    if (!res.length) { out.replaceChildren(h("p", { class: "resultado mal" }, `No hay suficientes lecturas para comparar: “${ea}” tiene ${A.filas.length} y “${eb}” tiene ${B.filas.length} (se necesitan al menos 5 por parámetro en cada periodo). Elija fechas en las que el equipo estuvo enviando datos.`)); return; }
    pintarComparacion(out, ultimaComparacion);
    $("#cmp-pdf").hidden = false;
  }
  T.interpretar = (r, ea, eb) => interpretar(r, ea, eb);
  T.fmtP = (p) => fmtP(p);
  function interpretar(r, ea, eb) {
    const v = S.VARS[r.k], dec = v.dec, abs = Math.abs(r.dif);
    const sentido = r.dif > 0 ? "aumentó" : "disminuyó";
    const pct = r.pct != null ? `, ${U.fmt(Math.abs(r.pct), 1)} %` : "";
    if (!r.sig) return `${v.nombre}: la diferencia entre “${ea}” y “${eb}” (${U.fmt(r.dif, dec)} ${v.unidad}${pct}) no es estadísticamente significativa una vez considerada la autocorrelación de las lecturas (p ${r.wEf.p < 0.001 ? "" : "= "}${fmtP(r.wEf.p)}). Puede atribuirse a la variabilidad normal del sistema.`;
    const base = `${v.nombre}: ${sentido} ${U.fmt(abs, dec)} ${v.unidad}${r.pct != null ? ` (${U.fmt(Math.abs(r.pct), 1)} %)` : ""} de “${ea}” a “${eb}” (p ${r.wEf.p < 0.001 ? "" : "= "}${fmtP(r.wEf.p)}, d de Cohen = ${U.fmt(Math.abs(r.dCohen), 2)}). `;
    if (r.k === "ce") return base + (r.dif < 0
      ? `Menos iones en disolución: equivale a unos ${U.fmt(abs * 0.64, 0)} mg/L menos de sólidos disueltos (k = 0.64). Es compatible con dilución por lluvia o por aporte de agua de menor mineralización.`
      : `Más iones en disolución: equivale a unos ${U.fmt(abs * 0.64, 0)} mg/L más de sólidos disueltos (k = 0.64). Es compatible con concentración por evaporación, escurrimiento con sales o una descarga. Si no hubo cambio de temperatura medido, parte de la diferencia puede deberse a ella (≈ 2 % por °C).`);
    if (r.k === "ph") return base + `La concentración media de H⁺ cambió ${U.fmt(10 ** Math.abs(r.dif), 2)} veces. ` + (r.dif > 0
      ? "Un aumento de pH es compatible con fotosíntesis activa (consumo de CO₂ y desplazamiento del equilibrio de carbonatos hacia CO₃²⁻)."
      : "Una disminución de pH es compatible con respiración y descomposición de materia orgánica (liberación de CO₂), o con aporte de agua de lluvia (pH ≈ 5.6 por el CO₂ atmosférico).");
    if (r.k === "turb") return base + (r.dif > 0
      ? "Mayor voltaje indica agua más clara: menos sólidos suspendidos, por ejemplo por sedimentación."
      : "Menor voltaje indica agua más turbia: más sólidos suspendidos, por ejemplo por escorrentía, resuspensión de sedimentos o proliferación de algas.");
    if (r.k === "nivel") return base + (r.dif > 0 ? "El aumento de nivel indica aporte de agua (lluvia o escurrimiento); conviene revisarlo junto con la conductividad (dilución)." : "La disminución de nivel indica evaporación, infiltración o extracción; puede acompañarse de un aumento de conductividad (concentración).");
    return base;
  }
  function pintarComparacion(out, c) {
    const filas = c.res.map((r) => {
      const v = S.VARS[r.k], d = v.dec;
      return h("tr", {}, h("td", { class: "izq" }, `${v.nombre}${v.unidad ? ` (${v.unidad})` : ""}`),
        h("td", {}, `${U.fmt(r.da.media, d + 1)} ± ${U.fmt(r.da.de, d + 1)}`), h("td", {}, r.da.n.toLocaleString("es-MX")),
        h("td", {}, `${U.fmt(r.db.media, d + 1)} ± ${U.fmt(r.db.de, d + 1)}`), h("td", {}, r.db.n.toLocaleString("es-MX")),
        h("td", {}, `${r.dif > 0 ? "+" : ""}${U.fmt(r.dif, d + 1)}${r.pct != null ? ` (${r.pct > 0 ? "+" : ""}${U.fmt(r.pct, 1)} %)` : ""}`),
        h("td", {}, `${U.fmt(r.w.t, 2)} (${U.fmt(r.w.gl, 0)})`), h("td", {}, fmtP(r.wEf.p)), h("td", {}, fmtP(r.mw.p)),
        h("td", {}, h("span", { class: "chip chico " + (r.sig ? "e1" : "e0") }, h("span", {}, r.sig ? "Sí" : "No"))));
    });
    out.replaceChildren(
      h("div", { class: "tabla-scroll" }, h("table", { class: "tabla-cmp" },
        h("thead", {}, h("tr", {}, h("th", { class: "izq" }, "Parámetro"), h("th", {}, `${c.ea}: media ± DE`), h("th", {}, "n"), h("th", {}, `${c.eb}: media ± DE`), h("th", {}, "n"),
          h("th", {}, "Diferencia (B − A)"), h("th", {}, "t de Welch (gl)"), h("th", { title: "p corregida por autocorrelación (n efectivo)" }, "p*"), h("th", {}, "p Mann-Whitney"), h("th", {}, "¿Diferencia significativa?"))),
        h("tbody", {}, ...filas))),
      h("p", { class: "nota" }, "p*: valor p de la prueba t de Welch calculado con el número efectivo de lecturas independientes, n·(1 − ρ₁)/(1 + ρ₁), porque las lecturas consecutivas de un sensor están autocorrelacionadas. Se considera significativa si p* < 0.05. Mann-Whitney: prueba no paramétrica de apoyo (sin corrección)."),
      ...c.res.filter((r) => r.excl).map((r) => h("p", { class: "nota" }, `Se excluyeron ${r.excl.toLocaleString("es-MX")} lecturas de conductividad menores a ${cfg().ce.minValida} µS/cm (sonda fuera del agua o desconectada).`)),
      h("h3", { class: "sub-dlg" }, "Interpretación"),
      ...c.res.map((r) => h("p", { class: "cmp-int" }, interpretar(r, c.ea, c.eb))));
  }
  async function pdfComparacion() {
    const c = ultimaComparacion; if (!c) return;
    const LIB = S.exportar.LIB;
    await U.cargarScript(LIB.jspdf); await U.cargarScript(LIB.autotable);
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ unit: "mm", format: "letter" });
    const A = U.autoria();
    doc.setProperties({ title: "Comparación de periodos", author: A.autores.join(", "), creator: `${S.TITULO} · ${A.proyecto}` });
    const M = 18, W = doc.internal.pageSize.getWidth();
    let y = 20;
    doc.setFont("times", "bold"); doc.setFontSize(15); doc.text("Comparación estadística de dos periodos", M, y); y += 7;
    doc.setFont("times", "normal"); doc.setFontSize(10.5);
    const linea = (t) => { const l = doc.splitTextToSize(t, W - 2 * M); if (y + l.length * 5 > 260) { doc.addPage(); y = 20; } doc.text(l, M, y); y += l.length * 5 + 1.5; };
    linea(`Equipo: ${nomS(c.s)} (canal ${cfg().canales[c.s].id}). Generado el ${U.fecha(Date.now())} ${U.hora(Date.now())}.`);
    linea(`Periodo A, “${c.ea}”: ${U.fecha(c.a0)} ${U.hora(c.a0)} a ${U.fecha(c.a1)} ${U.hora(c.a1)}.`);
    linea(`Periodo B, “${c.eb}”: ${U.fecha(c.b0)} ${U.hora(c.b0)} a ${U.fecha(c.b1)} ${U.hora(c.b1)}.`);
    linea("Método: se compararon las medias con la prueba t de Welch (varianzas distintas). Como las lecturas consecutivas de un sensor no son independientes, el valor p se calculó con el número efectivo de lecturas n·(1 − ρ₁)/(1 + ρ₁), donde ρ₁ es la autocorrelación de orden 1. Como prueba de apoyo se usó la U de Mann-Whitney. Nivel de significancia: 0.05.");
    doc.autoTable({ startY: y + 2, margin: { left: M, right: M }, styles: { font: "helvetica", fontSize: 8.5 }, headStyles: { fillColor: [23, 77, 56] },
      head: [["Parámetro", "Media A ± DE (n)", "Media B ± DE (n)", "Diferencia", "t (gl)", "p*", "p M-W", "Signif."]],
      body: c.res.map((r) => { const v = S.VARS[r.k], d = v.dec; return [`${v.nombre}${v.unidad ? ` (${v.unidad})` : ""}`, `${U.fmt(r.da.media, d + 1)} ± ${U.fmt(r.da.de, d + 1)} (${r.da.n})`, `${U.fmt(r.db.media, d + 1)} ± ${U.fmt(r.db.de, d + 1)} (${r.db.n})`,
        `${U.fmt(r.dif, d + 1)}${r.pct != null ? ` (${U.fmt(r.pct, 1)} %)` : ""}`, `${U.fmt(r.w.t, 2)} (${U.fmt(r.w.gl, 0)})`, fmtP(r.wEf.p), fmtP(r.mw.p), r.sig ? "Sí" : "No"]; }) });
    y = doc.lastAutoTable.finalY + 8;
    for (const r of c.res.filter((x) => x.excl)) { doc.setFontSize(9); linea(`Se excluyeron ${r.excl} lecturas de conductividad menores a ${cfg().ce.minValida} µS/cm (sonda fuera del agua o desconectada).`); doc.setFontSize(10.5); }
    doc.setFont("times", "bold"); doc.setFontSize(12); doc.text("Interpretación", M, y); y += 6;
    doc.setFont("times", "normal"); doc.setFontSize(10.5);
    for (const r of c.res) linea(interpretar(r, c.ea, c.eb));
    doc.setFontSize(7); doc.setTextColor(150); doc.text(A.pie, M, 272);
    U.descargar(U.nombreArchivo(`SDRT_comparacion_sistema${c.s}`) + ".pdf", doc.output("blob"), "application/pdf");
  }

  /* ======================= 3. Calibraciones y verificaciones ======================= */
  const CLAVE_CAL = "sdrt2_calibraciones";
  const TOL = { ce: { v: 5, u: "%", rel: true }, ph: { v: 0.1, u: "unidades de pH", rel: false } };
  const DIAS_RECAL = 30;
  T.registros = () => U.leer(CLAVE_CAL, []);
  function guardarRegistros(l) { U.guardar(CLAVE_CAL, l.sort((a, b) => a.t - b.t)); pintarHistorial(); }
  const errorDe = (r) => (r.var === "ce" ? (100 * (r.medido - r.patron)) / r.patron : r.medido - r.patron);
  /** Registra una calibración (la llama el asistente de calibración por USB) */
  T.registrarCalibracion = (o) => { const l = T.registros(); l.push({ id: Date.now().toString(36), tipo: "calibracion", t: Date.now(), ...o }); guardarRegistros(l); };
  /** Registra una verificación con patrón */
  T.registrarVerificacion = (o) => { const l = T.registros(); l.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 5), tipo: "verificacion", t: Date.now(), ...o }); guardarRegistros(l); };

  /** Estado de la calibración de un sensor: {ultimaCal, verifs, deriva (por día), fechaLimite, recalibrar, motivo} */
  T.estadoCal = (s, v) => {
    const regs = T.registros().filter((r) => r.s === s && r.var === v);
    const cals = regs.filter((r) => r.tipo === "calibracion");
    const ultimaCal = cals[cals.length - 1] || null;
    const desde = ultimaCal ? ultimaCal.t : 0;
    const verifs = regs.filter((r) => r.tipo === "verificacion" && r.t >= desde);
    const tol = TOL[v].v;
    let deriva = null, fechaLimite = null;
    if (verifs.length >= 2) {
      const pts = verifs.map((r) => [(r.t - verifs[0].t) / 864e5, errorDe(r)]);
      const n = pts.length, sx = pts.reduce((a, p) => a + p[0], 0), sy = pts.reduce((a, p) => a + p[1], 0);
      const sxx = pts.reduce((a, p) => a + p[0] ** 2, 0), sxy = pts.reduce((a, p) => a + p[0] * p[1], 0);
      const den = n * sxx - sx * sx;
      if (den) {
        deriva = (n * sxy - sx * sy) / den; const b = (sy - deriva * sx) / n;
        if (deriva) { const lim = deriva > 0 ? tol : -tol; const dias = (lim - b) / deriva; if (dias > 0) fechaLimite = verifs[0].t + dias * 864e5; }
      }
    }
    const ultV = verifs[verifs.length - 1];
    let recalibrar = false, pronto = false, motivo = "";
    if (!ultimaCal) { motivo = "No hay calibraciones registradas en este dispositivo."; }
    else if (ultV && Math.abs(errorDe(ultV)) > tol) { recalibrar = true; motivo = `La última verificación se salió de la tolerancia (±${tol} ${TOL[v].u}).`; }
    else if (Date.now() - ultimaCal.t > DIAS_RECAL * 864e5) { recalibrar = true; motivo = `Han pasado más de ${DIAS_RECAL} días desde la última calibración.`; }
    else if (fechaLimite && fechaLimite - Date.now() < 7 * 864e5) { recalibrar = fechaLimite < Date.now(); pronto = !recalibrar; motivo = `Por la deriva observada, el error llegaría a la tolerancia alrededor del ${U.fecha(fechaLimite)}.`; }
    else motivo = "Calibración vigente.";
    if (!recalibrar && ultimaCal && Date.now() - ultimaCal.t > (DIAS_RECAL - 5) * 864e5) { pronto = true; if (motivo === "Calibración vigente.") motivo = `La calibración vence el ${U.fecha(ultimaCal.t + DIAS_RECAL * 864e5)} (cada ${DIAS_RECAL} días).`; }
    return { ultimaCal, verifs, deriva, fechaLimite, recalibrar, pronto, motivo, tol };
  };

  let grafDeriva = null;
  function pintarHistorial() {
    const cont = $("#ch-lista");
    if (!cont) return;
    const regs = T.registros().slice().reverse();
    // Estado por sensor
    const est = $("#ch-estado");
    const pares = [];
    for (const s of [1, 2]) for (const v of ["ce", "ph"]) if (T.registros().some((r) => r.s === s && r.var === v)) pares.push([s, v]);
    est.replaceChildren(...(pares.length ? pares.map(([s, v]) => {
      const e = T.estadoCal(s, v);
      const deriva = e.deriva != null ? ` Deriva: ${e.deriva > 0 ? "+" : ""}${U.fmt(e.deriva, 3)} ${TOL[v].rel ? "%" : "pH"} por día.` : "";
      return h("div", { class: "ch-sensor " + (e.recalibrar ? "mal" : e.pronto ? "pronto" : "ok") },
        h("b", {}, `Sensor de ${v === "ce" ? "conductividad" : "pH"} · ${nomS(s)}`),
        h("span", {}, e.ultimaCal ? `Última calibración: ${U.fecha(e.ultimaCal.t)}. ` : ""), h("span", {}, `${e.recalibrar ? "Recalibrar: " : e.pronto ? "Recalibrar pronto: " : ""}${e.motivo}${deriva}`));
    }) : [h("p", { class: "nota" }, window.SDRT_MOVIL ? "Aún no hay registros. Puede registrar sus verificaciones con solución patrón aquí abajo." : "Aún no hay registros. Las calibraciones hechas desde Ajustes → El nodo por cable USB se registran solas; las verificaciones se pueden registrar aquí.")]));
    // Tabla
    cont.replaceChildren(...regs.map((r) => {
      const b = h("button", { class: "btn-ico", type: "button", title: "Borrar registro", "aria-label": "Borrar registro", html: U.ic("borrar") });
      b.addEventListener("click", () => { if (b.dataset.c !== "1") { b.dataset.c = "1"; b.classList.add("confirmar"); b.title = window.SDRT_MOVIL ? "Toque otra vez para borrar" : "Clic otra vez para borrar"; return; } guardarRegistros(T.registros().filter((x) => x.id !== r.id)); });
      const err = r.tipo === "verificacion" ? errorDe(r) : null;
      const fuera = err != null && Math.abs(err) > TOL[r.var].v;
      const det = r.tipo === "calibracion"
        ? `valor = ${U.fmt(r.m, 4)} × V ${r.b < 0 ? "−" : "+"} ${U.fmt(Math.abs(r.b), 4)}${r.r2 != null ? ` · R² ${U.fmt(r.r2, 4)}` : ""} · patrones: ${(r.puntos || []).map((p) => U.fmt(p.valor, r.var === "ce" ? 0 : 2)).join(", ")}`
        : `patrón ${U.fmt(r.patron, r.var === "ce" ? 0 : 2)} · medido ${U.fmt(r.medido, r.var === "ce" ? 1 : 2)} · error ${err > 0 ? "+" : ""}${U.fmt(err, r.var === "ce" ? 2 : 3)} ${r.var === "ce" ? "%" : "pH"}`;
      return h("tr", {}, h("td", { class: "izq" }, `${U.fecha(r.t)} ${U.hora(r.t)}`), h("td", { class: "izq" }, `S${r.s} · ${r.var === "ce" ? "CE" : "pH"}`),
        h("td", { class: "izq" }, h("span", { class: "chip chico " + (r.tipo === "calibracion" ? "e0" : fuera ? "e2" : "e0") }, h("span", {}, r.tipo === "calibracion" ? "Calibración" : fuera ? "Verificación fuera de tolerancia" : "Verificación"))),
        h("td", { class: "izq" }, det, r.nota ? h("small", { class: "ch-nota" }, ` · ${r.nota}`) : null), h("td", {}, b));
    }));
    $("#ch-vacio").hidden = regs.length > 0;
    // Gráfica de error de verificación en el tiempo
    const canvas = $("#ch-graf");
    if (grafDeriva) { grafDeriva.destroy(); grafDeriva = null; }
    const varG = $("#ch-gvar").value;
    const ver = T.registros().filter((r) => r.tipo === "verificacion" && r.var === varG);
    $("#ch-graf-caja").hidden = !ver.length || !window.Chart;
    if (!ver.length || !window.Chart) return;
    const tol = TOL[varG].v, cals = T.registros().filter((r) => r.tipo === "calibracion" && r.var === varG);
    const colores = { 1: "#2e7d5b", 2: "#db2777" };
    grafDeriva = new Chart(canvas, {
      type: "line",
      data: { datasets: [1, 2].filter((s) => ver.some((r) => r.s === s)).map((s) => ({ label: nomS(s), data: ver.filter((r) => r.s === s).map((r) => ({ x: r.t, y: errorDe(r) })),
        borderColor: colores[s], backgroundColor: colores[s], pointRadius: 4, tension: 0, borderWidth: 1.5 })) },
      options: { maintainAspectRatio: false, animation: false, parsing: false,
        scales: { x: { type: "time", min: Math.min(...ver.map((r) => r.t), ...cals.map((r) => r.t)) - 864e5, max: Math.max(Date.now(), ...ver.map((r) => r.t)) + 864e5,
          time: { unit: "day", tooltipFormat: "dd/MM/yyyy HH:mm", displayFormats: { day: "dd MMM" } }, ticks: { maxTicksLimit: 10, maxRotation: 0, callback: (v) => new Date(v).toLocaleDateString("es-MX", { day: "2-digit", month: "short" }) } }, y: { title: { display: true, text: varG === "ce" ? "Error vs patrón (%)" : "Error vs patrón (pH)" }, suggestedMin: -tol * 1.5, suggestedMax: tol * 1.5 } },
        plugins: { legend: { position: "top", align: "end" } } },
      plugins: [{ id: "tol", beforeDatasetsDraw(c) {
        const { ctx, chartArea: a, scales: { x, y } } = c;
        ctx.save();
        const y1 = y.getPixelForValue(tol), y2 = y.getPixelForValue(-tol);
        ctx.fillStyle = "rgba(16,185,129,.08)"; ctx.fillRect(a.left, Math.max(a.top, y1), a.right - a.left, Math.min(a.bottom, y2) - Math.max(a.top, y1));
        ctx.strokeStyle = "rgba(239,68,68,.6)"; ctx.setLineDash([5, 4]);
        for (const yy of [y1, y2]) if (yy > a.top && yy < a.bottom) { ctx.beginPath(); ctx.moveTo(a.left, yy); ctx.lineTo(a.right, yy); ctx.stroke(); }
        ctx.strokeStyle = "rgba(124,58,237,.7)"; ctx.setLineDash([2, 3]);
        for (const r of cals) { const px = x.getPixelForValue(r.t); if (px > a.left && px < a.right) { ctx.beginPath(); ctx.moveTo(px, a.top); ctx.lineTo(px, a.bottom); ctx.stroke(); } }
        ctx.restore();
      } }],
    });
  }
  function agregarVerificacionManual() {
    const s = Number($("#ch-sis").value), v = $("#ch-var").value, patron = num("#ch-patron"), medido = num("#ch-medido"), t = Date.parse($("#ch-fecha").value);
    const msg = $("#ch-msg");
    if (patron == null || medido == null || !isFinite(t) || patron <= 0) { msg.textContent = "Escriba el valor del patrón, el valor leído y la fecha."; msg.className = "resultado mal"; return; }
    T.registrarVerificacion({ s, var: v, patron, medido, t, nota: $("#ch-nota").value.trim().slice(0, 200) });
    const err = errorDe({ var: v, patron, medido });
    msg.textContent = `Registrada. Error: ${err > 0 ? "+" : ""}${U.fmt(err, v === "ce" ? 2 : 3)} ${v === "ce" ? "%" : "pH"} (tolerancia ±${TOL[v].v} ${TOL[v].u}).`;
    msg.className = "resultado " + (Math.abs(err) > TOL[v].v ? "mal" : "ok");
    $("#ch-medido").value = ""; $("#ch-nota").value = "";
  }
  function exportarRegistros() { U.descargar(U.nombreArchivo("SDRT_calibraciones") + ".json", JSON.stringify({ tipo: "sdrt-calibraciones", version: 1, registros: T.registros() }, null, 2), "application/json"); }
  const MAX_JSON_BYTES = 2 * 1024 * 1024;
  function importarRegistros(f) {
    if (!f || !/\.json$/i.test(f.name || "")) {
      $("#ch-msg").textContent = "Seleccione un archivo con extensión .json.";
      return;
    }
    if (f.size > MAX_JSON_BYTES) {
      $("#ch-msg").textContent = "El archivo supera el límite permitido (2 MB).";
      return;
    }
    const r = new FileReader();
    r.onload = () => {
      try {
        const j = JSON.parse(String(r.result || ""));
        if (!j || typeof j !== "object" || !Array.isArray(j.registros)) throw new Error("formato");
        const act = T.registros(), ids = new Set(act.map((x) => x.id));
        const nuevos = j.registros.slice(0, 2000)
          .filter((x) => x && typeof x === "object" && typeof x.id === "string" && x.id.trim() && !ids.has(x.id) && isFinite(Number(x.t)))
          .map((x) => ({
            id: x.id.slice(0, 40),
            t: Number(x.t),
            s: [1, 2].includes(Number(x.s)) ? Number(x.s) : 1,
            var: ["ce", "ph"].includes(x.var) ? x.var : "ce",
            tipo: x.tipo === "cal" ? "cal" : "ver",
            patron: isFinite(Number(x.patron)) ? Number(x.patron) : undefined,
            medido: isFinite(Number(x.medido)) ? Number(x.medido) : undefined,
            err: isFinite(Number(x.err)) ? Number(x.err) : undefined,
            m: isFinite(Number(x.m)) ? Number(x.m) : undefined,
            b: isFinite(Number(x.b)) ? Number(x.b) : undefined,
            nota: typeof x.nota === "string" ? x.nota.replace(/[\u0000-\u001F\u200B-\u200F\u202A-\u202E]/g, "").trim().slice(0, 200) : "",
          }));
        guardarRegistros(act.concat(nuevos));
        $("#ch-msg").textContent = `Se agregaron ${nuevos.length} registros.`;
      } catch (e) { $("#ch-msg").textContent = "El archivo no es un respaldo válido."; }
    };
    r.readAsText(f);
  }

  /* ======================= Enlace ======================= */
  function abrir(id) {
    document.querySelectorAll(".pop-panel").forEach((p) => p.classList.add("oculto"));
    $("#btn-herr").setAttribute("aria-expanded", "false");
    if (id === "dlg-cmp") {
      const E = S.app && S.app.estado;
      $("#cmp-sis").value = E && E.vista !== "comp" ? E.vista : "1";
      if (!$("#cmp-a0").value) presetPeriodos("dias");
    }
    if (id === "dlg-calhist") { $("#ch-fecha").value = aLocal(Date.now()); pintarHistorial(); }
    if (id === "dlg-calc" && S.calc) S.calc.abrir();
    $("#" + id).showModal();
  }
  function iniciar() {
    const on = (sel, ev, fn) => { const el = $(sel); if (el) el.addEventListener(ev, fn); };
    on("#btn-herr", "click", (e) => { e.stopPropagation(); const p = $("#menu-herr"); const ab = p.classList.contains("oculto"); document.querySelectorAll(".pop-panel").forEach((x) => x.classList.add("oculto")); p.classList.toggle("oculto", !ab); $("#btn-herr").setAttribute("aria-expanded", String(ab)); });
    document.querySelectorAll("[data-herr]").forEach((b) => b.addEventListener("click", () => abrir(b.dataset.herr)));
    document.addEventListener("click", (e) => { const p = $("#menu-herr"); if (p && !p.classList.contains("oculto") && !p.contains(e.target)) { p.classList.add("oculto"); $("#btn-herr").setAttribute("aria-expanded", "false"); } });
    // Comparar
    document.querySelectorAll("[data-cmp-preset]").forEach((b) => b.addEventListener("click", () => presetPeriodos(b.dataset.cmpPreset)));
    on("#cmp-ir", "click", comparar);
    on("#cmp-pdf", "click", pdfComparacion);
    // Calibraciones
    on("#ch-agregar", "click", agregarVerificacionManual);
    on("#ch-gvar", "change", pintarHistorial);
    on("#ch-var", "change", () => { $("#ch-patron").value = $("#ch-var").value === "ce" ? "1413" : "7.00"; });
    on("#ch-exportar", "click", exportarRegistros);
    on("#ch-importar", "change", (e) => { if (e.target.files[0]) importarRegistros(e.target.files[0]); e.target.value = ""; });
    document.querySelectorAll("#dlg-cmp input, #dlg-calhist input").forEach((i) => i.addEventListener("keydown", (e) => { if (e.key === "Enter") e.preventDefault(); }));
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", iniciar); else iniciar();
})(window.SDRT);
