/* =========================================================================
   SDRT · Calculadora química de laboratorio (uso general)
   Masa molar · Preparación de soluciones · Conversión de concentraciones ·
   Diluciones · Estequiometría (balanceo y reactivo limitante) · pH y
   amortiguadores · Gases ideales · Titulación · Beer-Lambert · Unidades ·
   Conductividad y SDT
   ========================================================================= */
(function (S) {
  "use strict";
  const U = S.u, h = U.h;
  const C = (S.calc = {});

  /* ======================= Pesos atómicos (IUPAC, valores convencionales) ======================= */
  const PESOS = {
    H: 1.008, He: 4.0026, Li: 6.94, Be: 9.0122, B: 10.81, C: 12.011, N: 14.007, O: 15.999, F: 18.998, Ne: 20.180,
    Na: 22.990, Mg: 24.305, Al: 26.982, Si: 28.085, P: 30.974, S: 32.06, Cl: 35.45, Ar: 39.948, K: 39.098, Ca: 40.078,
    Sc: 44.956, Ti: 47.867, V: 50.942, Cr: 51.996, Mn: 54.938, Fe: 55.845, Co: 58.933, Ni: 58.693, Cu: 63.546, Zn: 65.38,
    Ga: 69.723, Ge: 72.630, As: 74.922, Se: 78.971, Br: 79.904, Kr: 83.798, Rb: 85.468, Sr: 87.62, Y: 88.906, Zr: 91.224,
    Nb: 92.906, Mo: 95.95, Tc: 98, Ru: 101.07, Rh: 102.91, Pd: 106.42, Ag: 107.87, Cd: 112.41, In: 114.82, Sn: 118.71,
    Sb: 121.76, Te: 127.60, I: 126.90, Xe: 131.29, Cs: 132.91, Ba: 137.33, La: 138.91, Ce: 140.12, Pr: 140.91, Nd: 144.24,
    Pm: 145, Sm: 150.36, Eu: 151.96, Gd: 157.25, Tb: 158.93, Dy: 162.50, Ho: 164.93, Er: 167.26, Tm: 168.93, Yb: 173.05,
    Lu: 174.97, Hf: 178.49, Ta: 180.95, W: 183.84, Re: 186.21, Os: 190.23, Ir: 192.22, Pt: 195.08, Au: 196.97, Hg: 200.59,
    Tl: 204.38, Pb: 207.2, Bi: 208.98, Po: 209, At: 210, Rn: 222, Fr: 223, Ra: 226, Ac: 227, Th: 232.04,
    Pa: 231.04, U: 238.03, Np: 237, Pu: 244, Am: 243, Cm: 247, Bk: 247, Cf: 251, Es: 252, Fm: 257, Md: 258, No: 259, Lr: 262,
  };
  const NA = 6.02214076e23, R_ATM = 0.082057366, KW = 1.0e-14;
  C.PESOS = PESOS;

  /* ======================= Formato y lectura ======================= */
  const SUP = { "-": "⁻", "+": "⁺", 0: "⁰", 1: "¹", 2: "²", 3: "³", 4: "⁴", 5: "⁵", 6: "⁶", 7: "⁷", 8: "⁸", 9: "⁹" };
  const SUB = { 0: "₀", 1: "₁", 2: "₂", 3: "₃", 4: "₄", 5: "₅", 6: "₆", 7: "₇", 8: "₈", 9: "₉" };
  const sci = (x, n = 4) => { const e = Math.floor(Math.log10(Math.abs(x))); let m = x / 10 ** e; if (Math.abs(Number(m.toFixed(n - 1))) >= 10) { m /= 10; return sci(m * 10 ** (e + 1), n); } return `${U.fmt(m, n - 1)} × 10${String(e).replace(/./g, (c) => SUP[c] || c)}`; };
  /** número con n cifras significativas (notación científica si es muy grande o pequeño) */
  const sig = (x, n = 4) => {
    if (x == null || !isFinite(x)) return "—";
    if (x === 0) return "0";
    const a = Math.abs(x);
    if (a >= 1e6 || a < 1e-3) return sci(x, n);
    const d = Math.max(0, Math.min(8, n - 1 - Math.floor(Math.log10(a))));
    return Number(x.toFixed(d)).toLocaleString("es-MX", { maximumFractionDigits: d });
  };
  C.sig = sig;
  /** Fórmula con subíndices para mostrar */
  const bonita = (f) => String(f).replace(/\^(\d*)([+-])/g, (m, n, s) => (n.replace(/./g, (c) => SUP[c]) + SUP[s])).replace(/([A-Za-z)\]])(\d+)/g, (m, a, n) => a + n.replace(/./g, (c) => SUB[c]));
  /** Lee un número de un campo: acepta coma decimal y notación 1e-5 o 1×10^-5. null = vacío, NaN = inválido */
  function leer(el) {
    if (!el) return null;
    let t = String(el.value || "").trim();
    if (!t) return null;
    t = t.replace(/\s/g, "").replace(",", ".").replace(/[x×·*]10\^?/i, "e").replace(/[⁻−]/g, "-");
    const v = Number(t);
    return isFinite(v) ? v : NaN;
  }

  /* ======================= Fórmulas químicas ======================= */
  /** Interpreta una fórmula: paréntesis, corchetes, hidratos (· o *), carga (^2-, ^+, o + / - final) y estado (s, l, g, aq) */
  function analizar(txt) {
    let s = String(txt || "").trim().replace(/\s+/g, "").replace(/[₀-₉]/g, (c) => String(c.charCodeAt(0) - 8320));
    s = s.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]/g, (c) => String("⁰¹²³⁴⁵⁶⁷⁸⁹".indexOf(c))).replace(/⁺/g, "+").replace(/⁻/g, "-");
    if (!s) throw new Error("Escriba una fórmula.");
    s = s.replace(/\((s|l|g|aq|ac)\)$/i, "");
    let carga = 0;
    let m = s.match(/\^(\d*)([+-])$/) || s.match(/\{(\d*)([+-])\}$/);
    if (m) { carga = (m[1] ? Number(m[1]) : 1) * (m[2] === "+" ? 1 : -1); s = s.slice(0, s.length - m[0].length); }
    else if (/[+-]$/.test(s) && s.length > 1) { carga = s.endsWith("+") ? 1 : -1; s = s.slice(0, -1); }
    if (s === "e") return { atomos: {}, carga: carga || -1, masa: 0 };
    const atomos = {};
    for (const parte0 of s.split(/[·•*]/)) {
      let parte = parte0, coef = 1;
      const mc = parte.match(/^(\d+)(?=[A-Z(\[{])/);
      if (mc) { coef = Number(mc[1]); parte = parte.slice(mc[1].length); }
      if (!parte) throw new Error("Fórmula incompleta.");
      let i = 0;
      const numero = () => { let t = ""; while (i < parte.length && /\d/.test(parte[i])) t += parte[i++]; return t ? Number(t) : 1; };
      const grupo = (cierre) => {
        const cnt = {};
        while (i < parte.length) {
          const c = parte[i];
          if ("([{".includes(c)) {
            i++;
            const sub = grupo({ "(": ")", "[": "]", "{": "}" }[c]);
            const n = numero();
            for (const k in sub) cnt[k] = (cnt[k] || 0) + sub[k] * n;
          } else if (")]}".includes(c)) {
            if (c !== cierre) throw new Error(`Paréntesis “${c}” sin abrir.`);
            i++; return cnt;
          } else if (/[A-Z]/.test(c)) {
            let el = c; i++;
            if (i < parte.length && /[a-z]/.test(parte[i])) { el += parte[i]; i++; }
            if (!(el in PESOS)) throw new Error(`“${el}” no es un elemento. Recuerde: mayúscula para la primera letra (Co = cobalto, CO = monóxido de carbono).`);
            cnt[el] = (cnt[el] || 0) + numero();
          } else throw new Error(`Carácter no válido en la fórmula: “${c}”.`);
        }
        if (cierre) throw new Error("Falta cerrar un paréntesis.");
        return cnt;
      };
      const cnt = grupo(null);
      for (const k in cnt) atomos[k] = (atomos[k] || 0) + cnt[k] * coef;
    }
    let masa = 0;
    for (const k in atomos) masa += PESOS[k] * atomos[k];
    return { atomos, carga, masa };
  }
  C.analizar = analizar;
  const masaMolar = (f) => analizar(f).masa;

  /* ======================= Balanceo de ecuaciones (aritmética exacta) ======================= */
  const absB = (a) => (a < 0n ? -a : a);
  const gcdB = (a, b) => { a = absB(a); b = absB(b); while (b) [a, b] = [b, a % b]; return a; };
  const lcmB = (a, b) => (a / gcdB(a, b)) * b;
  function separarLado(txt) {
    return txt.split(/\s*\+\s*(?=[A-Z0-9(\[{e])/).map((x) => x.trim()).filter(Boolean)
      .map((x) => x.replace(/^\d+\s*(?=[A-Z(\[{])/, ""));   // quita coeficientes que haya escrito el usuario
  }
  function balancear(txt) {
    const partes = String(txt).split(/\s*(?:->|→|⟶|=>|<=>|⇌|=)\s*/);
    if (partes.length !== 2) throw new Error("Escriba reactivos y productos separados por una flecha: A + B -> C + D");
    const reac = separarLado(partes[0]), prod = separarLado(partes[1]);
    if (!reac.length || !prod.length) throw new Error("Faltan reactivos o productos.");
    const especies = reac.concat(prod).map((f) => ({ f, ...analizar(f) }));
    const elems = [...new Set(especies.flatMap((e) => Object.keys(e.atomos)))];
    const hayCarga = especies.some((e) => e.carga);
    const filas = elems.map((el) => especies.map((e, j) => BigInt((e.atomos[el] || 0) * (j < reac.length ? 1 : -1))));
    if (hayCarga) filas.push(especies.map((e, j) => BigInt(e.carga * (j < reac.length ? 1 : -1))));
    // Eliminación sin fracciones
    const M = filas.map((r) => r.slice()), n = especies.length, pivotes = [];
    let r = 0;
    for (let c = 0; c < n && r < M.length; c++) {
      let p = M.findIndex((row, i) => i >= r && row[c] !== 0n);
      if (p < 0) continue;
      [M[r], M[p]] = [M[p], M[r]];
      for (let i = 0; i < M.length; i++) {
        if (i === r || M[i][c] === 0n) continue;
        const a = M[r][c], b = M[i][c];
        M[i] = M[i].map((v, k) => v * a - M[r][k] * b);
        const g = M[i].reduce((x, y) => gcdB(x, y), 0n);
        if (g > 1n) M[i] = M[i].map((v) => v / g);
      }
      pivotes.push(c); r++;
    }
    const libres = [...Array(n).keys()].filter((c) => !pivotes.includes(c));
    if (libres.length === 0) throw new Error("La ecuación no se puede balancear: revise que las fórmulas estén bien escritas y que los mismos elementos aparezcan de ambos lados.");
    if (libres.length > 1) throw new Error("La ecuación admite varias formas de balancearse (en realidad son dos reacciones combinadas). Sepárela en reacciones independientes.");
    const f = libres[0];
    let L = 1n;
    pivotes.forEach((c, i) => { L = lcmB(L, absB(M[i][c])); });
    const x = new Array(n).fill(0n);
    x[f] = L;
    pivotes.forEach((c, i) => { x[c] = (-M[i][f] * L) / M[i][c]; });
    let g = x.reduce((a, b) => gcdB(a, b), 0n);
    let coef = x.map((v) => v / g);
    if (coef.every((v) => v <= 0n)) coef = coef.map((v) => -v);
    if (coef.some((v) => v <= 0n)) throw new Error("No existe un balance con coeficientes positivos: revise si algún compuesto está del lado equivocado.");
    return { reac: especies.slice(0, reac.length), prod: especies.slice(reac.length), coef: coef.map(Number) };
  }
  C.balancear = balancear;

  /* ======================= Equilibrio ácido-base ======================= */
  /** Resuelve el balance de carga para un ácido (Ka) o base (Kb) poliprótica de concentración c. pK: lista de pKa/pKb ("fuerte" = −8) */
  function equilibrio(tipo, c, pK) {
    const K = pK.map((p) => 10 ** -p), nK = K.length;
    const alfas = (x) => { const t = [1]; for (let i = 0; i < nK; i++) t.push(t[i] * K[i] / x); const s = t.reduce((a, b) => a + b, 0); return t.map((v) => v / s); };
    const f = (lx) => { const x = 10 ** lx; const a = alfas(x); return x - KW / x - c * a.reduce((acc, v, i) => acc + i * v, 0); };
    let lo = -16, hi = 2;
    for (let i = 0; i < 200; i++) { const mid = (lo + hi) / 2; if (f(mid) > 0) hi = mid; else lo = mid; }
    const x = 10 ** ((lo + hi) / 2);   // [H+] para ácido, [OH-] para base
    const hp = tipo === "acido" ? x : KW / x;
    return { pH: -Math.log10(hp), h: hp, oh: KW / hp, alfas: alfas(x) };
  }
  C.equilibrio = equilibrio;

  /* ======================= Catálogos ======================= */
  const ACIDOS = [
    ["", "Personalizado", "acido", ""],
    ["HCl", "Ácido clorhídrico (fuerte)", "acido", "fuerte"],
    ["HNO3", "Ácido nítrico (fuerte)", "acido", "fuerte"],
    ["H2SO4", "Ácido sulfúrico", "acido", "fuerte, 1.99"],
    ["H3PO4", "Ácido fosfórico", "acido", "2.15, 7.20, 12.35"],
    ["CH3COOH", "Ácido acético", "acido", "4.76"],
    ["HCOOH", "Ácido fórmico", "acido", "3.75"],
    ["HF", "Ácido fluorhídrico", "acido", "3.17"],
    ["H2CO3", "Ácido carbónico (CO₂ disuelto)", "acido", "6.35, 10.33"],
    ["C6H8O7", "Ácido cítrico", "acido", "3.13, 4.76, 6.40"],
    ["C7H6O2", "Ácido benzoico", "acido", "4.20"],
    ["HClO", "Ácido hipocloroso", "acido", "7.53"],
    ["NaOH", "Hidróxido de sodio (fuerte)", "base", "fuerte"],
    ["KOH", "Hidróxido de potasio (fuerte)", "base", "fuerte"],
    ["Ca(OH)2", "Hidróxido de calcio (fuerte, 2 OH⁻)", "base", "fuerte, fuerte"],
    ["NH3", "Amoniaco", "base", "4.75"],
    ["CH3NH2", "Metilamina", "base", "3.36"],
    ["Na2CO3", "Carbonato de sodio", "base", "3.67, 7.65"],
    ["NaHCO3", "Bicarbonato de sodio (como base)", "base", "7.65"],
  ];
  const AMORT = [
    ["", "Personalizado", ""], ["acetato", "Ácido acético / acetato", "4.76"], ["fosfato", "H₂PO₄⁻ / HPO₄²⁻ (fosfatos)", "7.20"],
    ["amonio", "NH₄⁺ / NH₃", "9.25"], ["bicarbonato", "H₂CO₃ / HCO₃⁻", "6.35"], ["carbonato", "HCO₃⁻ / CO₃²⁻", "10.33"],
    ["citrato", "Citrato (pKa₂)", "4.76"], ["tris", "TRIS", "8.07"], ["hepes", "HEPES", "7.55"], ["borato", "Borato", "9.24"],
  ];
  // Reactivos concentrados comerciales: fórmula, % m/m, densidad g/mL
  const CONCENTRADOS = [
    ["", "Personalizado", "", "", ""],
    ["HCl37", "Ácido clorhídrico 37 %", "HCl", 37, 1.19],
    ["H2SO498", "Ácido sulfúrico 98 %", "H2SO4", 98, 1.84],
    ["HNO365", "Ácido nítrico 65 %", "HNO3", 65, 1.39],
    ["HNO370", "Ácido nítrico 70 %", "HNO3", 70, 1.41],
    ["H3PO485", "Ácido fosfórico 85 %", "H3PO4", 85, 1.685],
    ["CH3COOH", "Ácido acético glacial 99.7 %", "CH3COOH", 99.7, 1.049],
    ["NH328", "Amoniaco (hidróxido de amonio) 28 % NH₃", "NH3", 28, 0.90],
    ["H2O230", "Peróxido de hidrógeno 30 %", "H2O2", 30, 1.11],
    ["HF48", "Ácido fluorhídrico 48 %", "HF", 48, 1.15],
  ];
  const KCL_25 = [[0.001, 146.9], [0.01, 1413], [0.1, 12880]];
  const UNIDADES = {
    "Temperatura": { especial: "temp", u: ["°C", "K", "°F"] },
    "Presión": { u: { atm: 101325, kPa: 1000, Pa: 1, bar: 1e5, "mmHg (Torr)": 133.322368, psi: 6894.757 } },
    "Volumen": { u: { L: 1, mL: 1e-3, "µL": 1e-6, "m³": 1000, "cm³": 1e-3, "dm³": 1, "gal (EUA)": 3.785411784 } },
    "Masa": { u: { kg: 1000, g: 1, mg: 1e-3, "µg": 1e-6, lb: 453.59237, oz: 28.349523 } },
    "Energía": { u: { J: 1, kJ: 1000, cal: 4.184, kcal: 4184, eV: 1.602176634e-19, "L·atm": 101.325, Wh: 3600 } },
    "Cantidad de sustancia": { u: { mol: 1, mmol: 1e-3, "µmol": 1e-6, kmol: 1000, "partículas": 1 / NA } },
    "Longitud de onda": { u: { nm: 1e-9, "µm": 1e-6, "Å": 1e-10, m: 1, cm: 1e-2 } },
  };

  /* ======================= Construcción de la interfaz ======================= */
  const campo = (id, etq, valor = "", ph = "", extra = {}) => h("label", { class: "campo" }, etq,
    h("input", { id, type: "text", inputmode: "decimal", autocomplete: "off", spellcheck: "false", value: valor, placeholder: ph, ...extra }));
  const campoTxt = (id, etq, valor = "", ph = "") => h("label", { class: "campo" }, etq,
    h("input", { id, type: "text", autocomplete: "off", spellcheck: "false", value: valor, placeholder: ph }));
  const selector = (id, etq, ops, val) => h("label", { class: "campo" }, etq,
    h("select", { id }, ...ops.map(([v, t]) => h("option", { value: v, ...(v === val ? { selected: "" } : {}) }, t))));
  const fila = (...xs) => h("div", { class: "fila-campos" }, ...xs);
  const nota = (t) => h("p", { class: "nota" }, t);
  const sub = (t) => h("h3", { class: "sub-dlg" }, t);
  const salida = (id) => h("div", { class: "cq-salida", id, "aria-live": "polite" });
  const tabla = (filas, cab) => h("table", { class: "tabla tabla-cq" },
    cab ? h("thead", {}, h("tr", {}, ...cab.map((c) => h("th", {}, c)))) : null,
    h("tbody", {}, ...filas.map((f) => h("tr", {}, ...f.map((c, i) => h("td", { class: i ? "num" : "" }, c))))));
  const g = (id) => document.getElementById(id);
  const v = (id) => leer(g(id));
  const pintar = (id, ...nodos) => g(id).replaceChildren(...nodos.filter(Boolean));
  const error = (id, msg) => pintar(id, h("p", { class: "resultado mal" }, msg));
  const linea = (t) => h("p", { class: "cq-res" }, t);
  const destacado = (etq, val) => h("p", { class: "cq-grande" }, h("span", {}, etq), h("b", { class: "num" }, val));
  /** Resuelve "deje vacío el que quiera calcular": devuelve el índice del vacío o un mensaje */
  function unVacio(vals, nombres) {
    const vac = vals.map((x, i) => (x == null ? i : -1)).filter((i) => i >= 0);
    if (vals.some((x) => Number.isNaN(x))) return "Hay un valor que no es un número.";
    if (vac.length !== 1) return `Llene ${vals.length - 1} valores y deje vacío el que quiere calcular (${nombres.join(", ")}).`;
    return vac[0];
  }

  /* ---------------- 1. Masa molar ---------------- */
  function pMasa() {
    return [
      nota("Escriba cualquier fórmula: NaCl, Ca(OH)2, CuSO4·5H2O (o CuSO4*5H2O), K4[Fe(CN)6], Al2(SO4)3. Respete mayúsculas: Co es cobalto y CO es monóxido de carbono."),
      fila(campoTxt("mm-f", "Fórmula", "CuSO4·5H2O")),
      salida("mm-res"),
      sub("Gramos ↔ moles ↔ partículas"),
      nota("Escriba un solo valor; los otros se calculan."),
      fila(campo("mm-g", "Masa (g)"), campo("mm-n", "Cantidad (mol)"), campo("mm-p", "Partículas")),
      salida("mm-conv"),
    ];
  }
  let mmUltimo = null;
  function cMasa(ev) {
    let r;
    try { r = analizar(g("mm-f").value); } catch (e) { error("mm-res", e.message); pintar("mm-conv"); return; }
    if (!Object.keys(r.atomos).length) { error("mm-res", "Escriba una fórmula."); return; }
    const filas = Object.entries(r.atomos).map(([el, n]) => [el, sig(n, 6), `${U.fmt(PESOS[el], 3)}`, U.fmt(PESOS[el] * n, 3), `${U.fmt((100 * PESOS[el] * n) / r.masa, 2)} %`]);
    pintar("mm-res", destacado(`Masa molar de ${bonita(g("mm-f").value.trim())}`, `${U.fmt(r.masa, 3)} g/mol`),
      tabla(filas, ["Elemento", "Átomos", "Masa atómica", "Aporte (g/mol)", "% en masa"]),
      r.carga ? nota(`Carga del ion: ${r.carga > 0 ? "+" : ""}${r.carga}. La masa de los electrones es despreciable.`) : null);
    // conversión: el campo que editó el usuario manda
    const id = ev && ev.target && ["mm-g", "mm-n", "mm-p"].includes(ev.target.id) ? ev.target.id : mmUltimo;
    if (!id) return;
    mmUltimo = id;
    const x = v(id);
    if (x == null || Number.isNaN(x)) { pintar("mm-conv"); return; }
    const n = id === "mm-g" ? x / r.masa : id === "mm-n" ? x : x / NA;
    if (id !== "mm-g") g("mm-g").value = sig(n * r.masa, 5).replace(/,/g, "");
    if (id !== "mm-n") g("mm-n").value = String(Number(n.toPrecision(5)));
    if (id !== "mm-p") g("mm-p").value = (n * NA).toExponential(4);
    const at = Object.values(r.atomos).reduce((a, b) => a + b, 0);
    pintar("mm-conv", linea(`${sig(n * r.masa)} g = ${sig(n)} mol = ${sci(n * NA)} unidades fórmula (${sci(n * NA * at)} átomos en total).`));
  }

  /* ---------------- 2. Preparar soluciones ---------------- */
  const UNID_CONC = [["M", "mol/L (M)"], ["mM", "mmol/L (mM)"], ["uM", "µmol/L (µM)"], ["N", "Normalidad (eq/L)"], ["gL", "g/L"], ["mgL", "mg/L (ppm)"], ["ugL", "µg/L (ppb)"], ["pv", "% m/v (g/100 mL)"]];
  /** Convierte una concentración a g/L. eq = equivalentes por mol (para N) */
  function aGL(val, u, M, eq) {
    switch (u) {
      case "M": return val * M; case "mM": return val * M / 1e3; case "uM": return val * M / 1e6;
      case "N": return (val / (eq || 1)) * M; case "gL": return val; case "mgL": return val / 1e3; case "ugL": return val / 1e6; case "pv": return val * 10;
    }
    return NaN;
  }
  const necesitaM = (u) => ["M", "mM", "uM", "N"].includes(u);
  function pPrep() {
    return [
      sub("A partir de un sólido"),
      fila(campoTxt("pr-f", "Fórmula del reactivo (como viene en el frasco)", "NaCl"), campo("pr-pur", "Pureza (%)", "100")),
      fila(campo("pr-c", "Concentración deseada", "0.1"), selector("pr-u", "Unidad", UNID_CONC, "M"), campo("pr-v", "Volumen de aforo (mL)", "250"), campo("pr-eq", "Equivalentes por mol (solo para N)", "1")),
      salida("pr-res"),
      sub("A partir de un reactivo líquido concentrado"),
      fila(selector("pc-pre", "Reactivo", CONCENTRADOS.map((c) => [c[0], c[1]]), "HCl37")),
      fila(campoTxt("pc-f", "Fórmula", "HCl"), campo("pc-pct", "Concentración del frasco (% m/m)", "37"), campo("pc-d", "Densidad (g/mL)", "1.19")),
      fila(campo("pc-c", "Molaridad deseada (mol/L)", "0.1"), campo("pc-v", "Volumen final (mL)", "1000")),
      salida("pc-res"),
    ];
  }
  function cPrep(ev) {
    // sólido
    try {
      const f = g("pr-f").value.trim(), u = g("pr-u").value, c = v("pr-c"), V = v("pr-v"), pur = v("pr-pur") ?? 100, eq = v("pr-eq") ?? 1;
      if (c == null || V == null || Number.isNaN(c) || Number.isNaN(V)) throw new Error("Escriba la concentración y el volumen.");
      if (!(pur > 0 && pur <= 100)) throw new Error("La pureza debe estar entre 0 y 100 %.");
      const M = f ? masaMolar(f) : NaN;
      if (necesitaM(u) && !(M > 0)) throw new Error("Para concentraciones molares escriba la fórmula del reactivo.");
      const gl = aGL(c, u, M, eq), gramos = (gl * V) / 1000 / (pur / 100);
      const n = M > 0 ? (gl * V) / 1000 / M : null;
      pintar("pr-res", destacado("Pese", `${sig(gramos, 4)} g`),
        linea(`${f ? `de ${bonita(f)}${M > 0 ? ` (M = ${U.fmt(M, 3)} g/mol)` : ""}` : ""}, disuelva en menos agua de la necesaria, transfiera a un matraz volumétrico de ${sig(V)} mL y afore.${pur < 100 ? ` Ya se corrigió por la pureza del ${sig(pur)} %.` : ""}`),
        n != null ? linea(`Contiene ${sig(n)} mol de soluto · ${sig(gl / M)} mol/L · ${sig(gl)} g/L · ${sig(gl * 1000)} mg/L.`) : null,
        /·|\*/.test(f) ? nota("La fórmula incluye el agua de hidratación, así que la masa ya considera el hidrato.") : null);
    } catch (e) { error("pr-res", e.message); }
    // concentrado
    if (ev && ev.target && ev.target.id === "pc-pre") {
      const p = CONCENTRADOS.find((x) => x[0] === g("pc-pre").value);
      if (p && p[0]) { g("pc-f").value = p[2]; g("pc-pct").value = p[3]; g("pc-d").value = p[4]; }
    }
    try {
      const f = g("pc-f").value.trim(), pct = v("pc-pct"), d = v("pc-d"), c = v("pc-c"), V = v("pc-v");
      if ([pct, d, c, V].some((x) => x == null || Number.isNaN(x))) throw new Error("Llene todos los datos del reactivo concentrado.");
      const M = masaMolar(f), stock = (pct / 100) * d * 1000 / M, mL = (c * V) / stock;
      if (c >= stock) throw new Error(`La concentración deseada es mayor que la del frasco (${sig(stock)} mol/L).`);
      const acido = /^H/.test(f) && !/^H2O2?$/.test(f);
      pintar("pc-res", destacado("Mida", `${sig(mL, 4)} mL`),
        linea(`del reactivo concentrado (${sig(stock)} mol/L; ${sig((pct / 100) * d * 1000)} g/L) y afore a ${sig(V)} mL. Obtendrá ${sig(c)} mol/L de ${bonita(f)}.`),
        acido ? nota("Seguridad: vierta siempre el ácido sobre el agua, nunca al revés, en campana de extracción y con lentes y guantes.") : null);
    } catch (e) { error("pc-res", e.message); }
  }

  /* ---------------- 3. Conversión de concentraciones ---------------- */
  function pConc() {
    return [
      nota("Convierte una concentración a todas las unidades. La fórmula se necesita para pasar entre unidades de masa y de moles."),
      fila(campoTxt("cc-f", "Fórmula del soluto", "CaCO3"), campo("cc-eq", "Equivalentes por mol (para N)", "2")),
      fila(campo("cc-v", "Valor", "100"), selector("cc-u", "Unidad", UNID_CONC, "mgL")),
      fila(campo("cc-d", "Densidad de la solución (g/mL, para % m/m y molalidad)", "1.000")),
      salida("cc-res"),
      nota("Ejemplo: la dureza del agua se expresa en mg/L de CaCO₃. En agua diluida, 1 mg/L ≈ 1 ppm."),
    ];
  }
  function cConc() {
    try {
      const f = g("cc-f").value.trim(), u = g("cc-u").value, val = v("cc-v"), eq = v("cc-eq") ?? 1, d = v("cc-d") ?? 1;
      if (val == null || Number.isNaN(val)) throw new Error("Escriba el valor.");
      const M = f ? masaMolar(f) : NaN;
      if (necesitaM(u) && !(M > 0)) throw new Error("Para convertir desde unidades molares escriba la fórmula.");
      const gl = aGL(val, u, M, eq), mol = gl / M;
      const filas = [];
      if (M > 0) filas.push(["mol/L (M)", sig(mol)], ["mmol/L", sig(mol * 1e3)], ["µmol/L", sig(mol * 1e6)], [`Normalidad (eq/L, ${sig(eq)} eq/mol)`, sig(mol * eq)], ["meq/L", sig(mol * eq * 1e3)]);
      filas.push(["g/L", sig(gl)], ["mg/L (ppm)", sig(gl * 1e3)], ["µg/L (ppb)", sig(gl * 1e6)], ["% m/v", sig(gl / 10)]);
      if (d > 0) {
        const pmm = gl / (d * 10);
        filas.push(["% m/m", sig(pmm)]);
        if (M > 0) { const disolvente = d * 1000 - gl; if (disolvente > 0) filas.push(["Molalidad (mol/kg de disolvente)", sig(mol / (disolvente / 1000))]); }
      }
      pintar("cc-res", tabla(filas, ["Unidad", "Valor"]));
    } catch (e) { error("cc-res", e.message); }
  }

  /* ---------------- 4. Diluciones ---------------- */
  function pDil() {
    return [
      nota("C₁·V₁ = C₂·V₂. Llene tres valores y deje vacío el que quiere calcular. Use las mismas unidades en C₁ y C₂, y en V₁ y V₂."),
      fila(campo("di-c1", "C₁ (solución concentrada)", "1"), campo("di-v1", "V₁ (volumen a tomar)")),
      fila(campo("di-c2", "C₂ (solución diluida)", "0.05"), campo("di-v2", "V₂ (volumen de aforo)", "100")),
      salida("di-res"),
      sub("Diluciones seriadas"),
      fila(campo("ds-c", "Concentración inicial", "1000"), campo("ds-f", "Factor de cada paso (ej. 10 = 1:10)", "10"), campo("ds-n", "Número de pasos", "5"), campo("ds-v", "Volumen final de cada tubo (mL)", "10")),
      salida("ds-res"),
    ];
  }
  function cDil() {
    const c1 = v("di-c1"), v1 = v("di-v1"), c2 = v("di-c2"), v2 = v("di-v2");
    const i = unVacio([c1, v1, c2, v2], ["C₁", "V₁", "C₂", "V₂"]);
    if (typeof i === "string") error("di-res", i);
    else {
      const r = [() => (c2 * v2) / v1, () => (c2 * v2) / c1, () => (c1 * v1) / v2, () => (c1 * v1) / c2][i]();
      const n = ["C₁", "V₁", "C₂", "V₂"][i];
      const extra = i === 1 ? ` Tome ${sig(r)} de la solución concentrada y afore a ${sig(v2)} (agregue ${sig(v2 - r)} de disolvente).` : i === 3 ? ` Factor de dilución: ${sig(c1 / c2)}.` : "";
      if ((i === 1 && r > v2) || (i === 3 && r < v1)) error("di-res", "Con esos datos la solución “diluida” quedaría más concentrada: revise C₁ y C₂.");
      else pintar("di-res", destacado(`${n} =`, sig(r)), extra ? linea(extra.trim()) : null);
    }
    const c = v("ds-c"), f = v("ds-f"), n = v("ds-n"), V = v("ds-v");
    if ([c, f, n, V].some((x) => x == null || Number.isNaN(x)) || f <= 1 || n < 1 || n > 15) { error("ds-res", "Llene los cuatro datos (factor mayor que 1, de 1 a 15 pasos)."); return; }
    const tomar = V / f;
    pintar("ds-res", linea(`En cada paso tome ${sig(tomar)} mL del tubo anterior y complete a ${sig(V)} mL con ${sig(V - tomar)} mL de disolvente.`),
      tabla([...Array(Math.round(n)).keys()].map((k) => [`Tubo ${k + 1}`, sig(c / f ** (k + 1)), `1:${sig(f ** (k + 1))}`]), ["Tubo", "Concentración", "Dilución total"]));
  }

  /* ---------------- 5. Estequiometría ---------------- */
  let estUltima = null;
  function pEst() {
    return [
      nota("Escriba la reacción con una flecha (->). Para iones use ^: Fe^3+, SO4^2-, e^- (electrones). Los coeficientes que escriba se ignoran: se balancea sola."),
      fila(campoTxt("es-eq", "Reacción", "KMnO4 + HCl -> KCl + MnCl2 + H2O + Cl2")),
      salida("es-res"),
      h("div", { id: "es-tabla" }),
    ];
  }
  function cEst(ev) {
    const id = ev && ev.target && ev.target.id;
    if (!id || id === "es-eq" || !estUltima) {
      try { estUltima = balancear(g("es-eq").value); }
      catch (e) { estUltima = null; error("es-res", e.message); pintar("es-tabla"); return; }
      const b = estUltima, txt = (arr, off) => arr.map((e, i) => `${b.coef[i + off] > 1 ? b.coef[i + off] + " " : ""}${bonita(e.f)}`).join(" + ");
      pintar("es-res", destacado("Balanceada", `${txt(b.reac, 0)} → ${txt(b.prod, b.reac.length)}`));
      // tabla de masas: se reconstruye solo cuando cambia la reacción
      const todos = b.reac.concat(b.prod);
      pintar("es-tabla", sub("Reactivo limitante y rendimiento teórico"),
        nota("Escriba la masa (g) disponible de cada reactivo. Si deja alguno vacío se considera en exceso."),
        h("table", { class: "tabla tabla-cq tabla-est" },
          h("thead", {}, h("tr", {}, ...["Especie", "Coef.", "M (g/mol)", "Masa disponible (g)", "mol", "Resultado"].map((t) => h("th", {}, t)))),
          h("tbody", {}, ...todos.map((e, i) => h("tr", {},
            h("td", {}, bonita(e.f)), h("td", { class: "num" }, String(b.coef[i])), h("td", { class: "num" }, U.fmt(e.masa, 3)),
            h("td", {}, i < b.reac.length ? h("input", { id: `es-m${i}`, type: "text", inputmode: "decimal", class: "inp-chico", autocomplete: "off", "aria-label": `Masa de ${e.f}` }) : ""),
            h("td", { class: "num", id: `es-n${i}` }), h("td", { id: `es-r${i}` }))))),
        salida("es-lim"));
    }
    const b = estUltima, nr = b.reac.length;
    const disp = b.reac.map((e, i) => { const m = v(`es-m${i}`); return m == null || Number.isNaN(m) || !(e.masa > 0) ? null : m / e.masa; });
    disp.forEach((n, i) => { g(`es-n${i}`).textContent = n == null ? "" : sig(n); });
    const avance = disp.map((n, i) => (n == null ? Infinity : n / b.coef[i]));
    const xi = Math.min(...avance);
    const todos = b.reac.concat(b.prod);
    if (!isFinite(xi)) { todos.forEach((e, i) => { g(`es-r${i}`).textContent = ""; }); pintar("es-lim", nota("Escriba al menos una masa de reactivo.")); return; }
    const lim = avance.indexOf(xi);
    todos.forEach((e, i) => {
      const cel = g(`es-r${i}`), n = xi * b.coef[i];
      if (i < nr) cel.textContent = i === lim ? "Limitante" : disp[i] == null ? `Se consumen ${sig(n * e.masa)} g` : `Sobran ${sig((disp[i] - n) * e.masa)} g`;
      else { cel.textContent = `${sig(n * e.masa)} g (${sig(n)} mol)`; g(`es-n${i}`).textContent = sig(n); }
    });
    pintar("es-lim", linea(`Reactivo limitante: ${bonita(b.reac[lim].f)}. Los productos indicados son el rendimiento teórico (100 %). Rendimiento real (%) = masa obtenida / masa teórica × 100.`));
  }

  /* ---------------- 6. pH y amortiguadores ---------------- */
  function pPH() {
    return [
      sub("pH de una solución de ácido o base"),
      fila(selector("ph-pre", "Sustancia", ACIDOS.map((a) => [a[0], a[1]]), "CH3COOH"), selector("ph-tipo", "Tipo", [["acido", "Ácido (pKa)"], ["base", "Base (pKb)"]], "acido")),
      fila(campo("ph-c", "Concentración (mol/L)", "0.1"), campoTxt("ph-pk", "pKa o pKb (separados por coma; “fuerte” si es fuerte)", "4.76")),
      salida("ph-res"),
      sub("Conversión pH ↔ [H⁺]"),
      fila(selector("ph-ct", "Dato conocido", [["ph", "pH"], ["h", "[H⁺] (mol/L)"], ["poh", "pOH"], ["oh", "[OH⁻] (mol/L)"]], "ph"), campo("ph-cv", "Valor", "7.25")),
      salida("ph-conv"),
      sub("Amortiguador (Henderson-Hasselbalch)"),
      fila(selector("am-pre", "Par ácido/base", AMORT.map((a) => [a[0], a[1]]), "fosfato"), campo("am-pk", "pKa", "7.20")),
      fila(campo("am-ha", "[Ácido] HA (mol/L)", "0.05"), campo("am-a", "[Base conjugada] A⁻ (mol/L)", "0.05")),
      salida("am-res"),
      nota("Para calcular la proporción para un pH deseado, deje vacías ambas concentraciones y escriba el pH deseado y la concentración total."),
      fila(campo("am-obj", "pH deseado", ""), campo("am-tot", "Concentración total del amortiguador (mol/L)", "0.1")),
      salida("am-res2"),
      nota("Kw = 1.0 × 10⁻¹⁴ a 25 °C. El cálculo resuelve el equilibrio completo (incluye la autoionización del agua) y considera actividades iguales a concentraciones."),
    ];
  }
  function cPH(ev) {
    const id = ev && ev.target && ev.target.id;
    if (id === "ph-pre") { const a = ACIDOS.find((x) => x[0] === g("ph-pre").value); if (a && a[0]) { g("ph-tipo").value = a[2]; g("ph-pk").value = a[3]; } }
    if (id === "am-pre") { const a = AMORT.find((x) => x[0] === g("am-pre").value); if (a && a[0]) g("am-pk").value = a[2]; }
    // equilibrio
    try {
      const c = v("ph-c"), tipo = g("ph-tipo").value;
      if (c == null || Number.isNaN(c) || c <= 0) throw new Error("Escriba una concentración mayor que 0.");
      const pk = g("ph-pk").value.split(/[,;]/).map((t) => t.trim().toLowerCase()).filter(Boolean).map((t) => (/^f/.test(t) ? -8 : Number(t.replace(",", "."))));
      if (!pk.length || pk.some((x) => !isFinite(x))) throw new Error("Escriba los pKa/pKb, o “fuerte”.");
      const r = equilibrio(tipo, c, pk);
      const nP = pk.length, sup = (q, sg) => (q ? (q > 1 ? String(q).replace(/./g, (d) => SUP[d]) : "") + sg : "");
      const nombreEsp = (i) => (tipo === "acido"
        ? `${nP - i > 0 ? "H" + (nP - i > 1 ? String(nP - i).replace(/./g, (d) => SUB[d]) : "") : ""}A${sup(i, "⁻")}`
        : `${i > 0 ? "BH" : "B"}${i > 1 ? String(i).replace(/./g, (d) => SUB[d]) : ""}${sup(i, "⁺")}`);
      const sp = r.alfas.map((a, i) => [nombreEsp(i), `${U.fmt(a * 100, 2)} %`, sig(a * c)]);
      const dis = (1 - r.alfas[0]) * 100;
      pintar("ph-res", destacado("pH =", U.fmt(r.pH, 2)),
        tabla([["[H⁺]", `${sci(r.h, 3)} mol/L`], ["[OH⁻]", `${sci(r.oh, 3)} mol/L`], ["pOH", U.fmt(14 - r.pH, 2)], [tipo === "acido" ? "Disociación" : "Protonación", `${U.fmt(dis, dis < 1 ? 3 : 1)} %`]]),
        pk.length > 1 || dis < 99 ? tabla(sp, ["Especie", "Fracción", "mol/L"]) : null,
        nota(tipo === "acido" ? "A representa la base conjugada sin protones ácidos." : "B representa la base; BH⁺ su ácido conjugado."));
    } catch (e) { error("ph-res", e.message); }
    // conversión
    const x = v("ph-cv"), t = g("ph-ct").value;
    if (x == null || Number.isNaN(x)) pintar("ph-conv");
    else {
      const ph = t === "ph" ? x : t === "h" ? (x > 0 ? -Math.log10(x) : NaN) : t === "poh" ? 14 - x : x > 0 ? 14 + Math.log10(x) : NaN;
      if (!isFinite(ph)) error("ph-conv", "Valor no válido.");
      else pintar("ph-conv", tabla([["pH", U.fmt(ph, 3)], ["[H⁺]", `${sci(10 ** -ph, 4)} mol/L`], ["pOH", U.fmt(14 - ph, 3)], ["[OH⁻]", `${sci(10 ** (ph - 14), 4)} mol/L`]]),
        linea(ph < 7 ? `Ácido: hay ${sig(10 ** (7 - ph), 3)} veces más H⁺ que en agua neutra.` : ph > 7 ? `Básico: hay ${sig(10 ** (ph - 7), 3)} veces menos H⁺ que en agua neutra.` : "Neutro a 25 °C."));
    }
    // amortiguador
    const pk = v("am-pk"), ha = v("am-ha"), a = v("am-a");
    if (pk == null || Number.isNaN(pk)) error("am-res", "Escriba el pKa.");
    else if (ha > 0 && a > 0) {
      const ph = pk + Math.log10(a / ha), rel = a / ha;
      pintar("am-res", destacado("pH =", U.fmt(ph, 2)),
        linea(`Relación base/ácido = ${sig(rel, 3)}. ${rel < 0.1 || rel > 10 ? "Fuera del intervalo útil (relación entre 0.1 y 10): la capacidad amortiguadora es baja." : `Intervalo útil de este amortiguador: pH ${U.fmt(pk - 1, 2)} a ${U.fmt(pk + 1, 2)}.`}`));
    } else pintar("am-res");
    const obj = v("am-obj"), tot = v("am-tot");
    if (pk != null && obj != null && !Number.isNaN(obj) && tot > 0) {
      const rel = 10 ** (obj - pk), cA = (tot * rel) / (1 + rel), cHA = tot - cA;
      pintar("am-res2", linea(`Para pH ${U.fmt(obj, 2)}: base/ácido = ${sig(rel, 3)} → [HA] = ${sig(cHA)} mol/L y [A⁻] = ${sig(cA)} mol/L.${Math.abs(obj - pk) > 1 ? " Atención: el pH deseado está a más de 1 unidad del pKa; elija otro par." : ""}`));
    } else pintar("am-res2");
  }

  /* ---------------- 7. Gases ideales ---------------- */
  const UP = { atm: 1, kPa: 1 / 101.325, mmHg: 1 / 760, bar: 1 / 1.01325, Pa: 1 / 101325 };
  const UV = { L: 1, mL: 1e-3, "m³": 1000 };
  function pGas() {
    return [
      nota("PV = nRT, con R = 0.082057 L·atm/(mol·K). Llene tres valores y deje vacío el que quiere calcular."),
      fila(campo("ga-p", "Presión", "1"), selector("ga-pu", "Unidad", Object.keys(UP).map((k) => [k, k]), "atm")),
      fila(campo("ga-v", "Volumen", ""), selector("ga-vu", "Unidad", Object.keys(UV).map((k) => [k, k]), "L")),
      fila(campo("ga-n", "Cantidad (mol)", "1"), campo("ga-t", "Temperatura", "25"), selector("ga-tu", "Unidad", [["C", "°C"], ["K", "K"]], "C")),
      fila(campoTxt("ga-f", "Fórmula del gas (opcional, para masa y densidad)", "CO2")),
      salida("ga-res"),
    ];
  }
  function cGas() {
    const P = v("ga-p"), V = v("ga-v"), n = v("ga-n"), t = v("ga-t");
    const i = unVacio([P, V, n, t], ["P", "V", "n", "T"]);
    if (typeof i === "string") { error("ga-res", i); return; }
    const pu = UP[g("ga-pu").value], vu = UV[g("ga-vu").value], tc = g("ga-tu").value === "C";
    const Pa = P == null ? null : P * pu, VL = V == null ? null : V * vu, TK = t == null ? null : tc ? t + 273.15 : t;
    if (TK != null && TK <= 0) { error("ga-res", "La temperatura absoluta debe ser mayor que 0 K."); return; }
    let r, txt;
    if (i === 0) { r = (n * R_ATM * TK) / VL; txt = `P = ${sig(r / pu)} ${g("ga-pu").value} (${sig(r)} atm)`; }
    if (i === 1) { r = (n * R_ATM * TK) / Pa; txt = `V = ${sig(r / vu)} ${g("ga-vu").value}`; }
    if (i === 2) { r = (Pa * VL) / (R_ATM * TK); txt = `n = ${sig(r)} mol`; }
    if (i === 3) { r = (Pa * VL) / (n * R_ATM); txt = `T = ${sig(r)} K (${sig(r - 273.15)} °C)`; }
    const nn = i === 2 ? r : n, VV = i === 1 ? r : VL, PP = i === 0 ? r : Pa, TT = i === 3 ? r : TK;
    let extra = null;
    try { const f = g("ga-f").value.trim(); if (f) { const M = masaMolar(f); extra = linea(`${bonita(f)}: masa = ${sig(nn * M)} g · densidad = ${sig((PP * M) / (R_ATM * TT))} g/L · volumen molar = ${sig(VV / nn)} L/mol.`); } }
    catch (e) { extra = h("p", { class: "resultado mal" }, e.message); }
    pintar("ga-res", destacado("", txt), extra, nota("Condiciones normales (STP, IUPAC): 0 °C y 1 bar → 22.71 L/mol. A 25 °C y 1 atm: 24.47 L/mol."));
  }

  /* ---------------- 8. Titulación ---------------- */
  function pTit() {
    return [
      nota("Calcula la concentración de la muestra a partir del volumen gastado de titulante en el punto de equivalencia."),
      fila(campo("ti-ct", "Concentración del titulante (mol/L)", "0.1"), campo("ti-vt", "Volumen gastado de titulante (mL)", "12.35")),
      fila(campo("ti-vm", "Volumen de muestra (mL)", "25")),
      fila(campo("ti-a", "Coeficiente del analito en la reacción", "1"), campo("ti-b", "Coeficiente del titulante", "1")),
      fila(campoTxt("ti-f", "Fórmula del analito (opcional, para g/L y mg/L)", "CH3COOH")),
      salida("ti-res"),
      nota("Ejemplos: HCl + NaOH → 1:1. H₂SO₄ + 2 NaOH → analito 1, titulante 2. Dureza con EDTA → 1:1 (exprese como CaCO₃)."),
    ];
  }
  function cTit() {
    const ct = v("ti-ct"), vt = v("ti-vt"), vm = v("ti-vm"), a = v("ti-a") ?? 1, b = v("ti-b") ?? 1;
    if ([ct, vt, vm].some((x) => x == null || Number.isNaN(x)) || vm <= 0 || b <= 0) { error("ti-res", "Llene concentración y volumen del titulante, y volumen de la muestra."); return; }
    const nt = (ct * vt) / 1000, na = nt * (a / b), c = na / (vm / 1000);
    let extra = null;
    try { const f = g("ti-f").value.trim(); if (f) { const M = masaMolar(f); extra = linea(`${bonita(f)}: ${sig(c * M)} g/L = ${sig(c * M * 1000)} mg/L · ${sig(na * M * 1000)} mg en la alícuota · ${sig((c * M) / 10)} % m/v.`); } }
    catch (e) { extra = h("p", { class: "resultado mal" }, e.message); }
    pintar("ti-res", destacado("Concentración de la muestra =", `${sig(c)} mol/L`),
      linea(`Moles de titulante: ${sig(nt)} mol → moles de analito: ${sig(na)} mol (relación ${sig(a)}:${sig(b)}).`), extra);
  }

  /* ---------------- 9. Beer-Lambert ---------------- */
  function pBeer() {
    return [
      nota("A = ε·b·c. Llene tres valores y deje vacío el que quiere calcular. Si conoce la transmitancia, escríbala y deje vacía la absorbancia."),
      fila(campo("bl-a", "Absorbancia A", "0.452"), campo("bl-t", "Transmitancia (%)", "")),
      fila(campo("bl-e", "ε, absortividad molar (L·mol⁻¹·cm⁻¹)", "6220"), campo("bl-b", "b, paso óptico (cm)", "1"), campo("bl-c", "c, concentración (mol/L)", "")),
      salida("bl-res"),
      nota("La relación es lineal aproximadamente entre A = 0.1 y 1.0; fuera de ese intervalo diluya la muestra o use otra celda."),
    ];
  }
  function cBeer() {
    let A = v("bl-a");
    const T = v("bl-t");
    if (A == null && T != null && T > 0) A = 2 - Math.log10(T);
    const e = v("bl-e"), b = v("bl-b"), c = v("bl-c");
    const i = unVacio([A, e, b, c], ["A", "ε", "b", "c"]);
    if (typeof i === "string") { error("bl-res", i); return; }
    const r = [() => e * b * c, () => A / (b * c), () => A / (e * c), () => A / (e * b)][i]();
    const AA = i === 0 ? r : A;
    const etq = ["A", "ε", "b", "c"][i], un = ["", " L·mol⁻¹·cm⁻¹", " cm", " mol/L"][i];
    pintar("bl-res", destacado(`${etq} =`, `${sig(r)}${un}`),
      linea(`Transmitancia: ${sig(100 * 10 ** -AA)} %.${i === 3 ? ` Equivale a ${sig(r * 1e6)} µmol/L.` : ""}${AA > 1.5 ? " Absorbancia alta: conviene diluir." : AA < 0.1 ? " Absorbancia baja: la incertidumbre relativa es grande." : ""}`));
  }

  /* ---------------- 10. Unidades ---------------- */
  function pUni() {
    const cats = Object.keys(UNIDADES);
    return [
      fila(selector("un-cat", "Magnitud", cats.map((c) => [c, c]), "Presión"), campo("un-v", "Valor", "1"), h("label", { class: "campo" }, "Desde", h("select", { id: "un-de" }))),
      salida("un-res"),
    ];
  }
  let unCat = null;
  function cUni() {
    const cat = g("un-cat").value, def = UNIDADES[cat];
    const lista = def.especial ? def.u : Object.keys(def.u);
    if (unCat !== cat) { unCat = cat; g("un-de").replaceChildren(...lista.map((u) => h("option", { value: u }, u))); }
    const x = v("un-v"), de = g("un-de").value;
    if (x == null || Number.isNaN(x)) { error("un-res", "Escriba un valor."); return; }
    let filas;
    if (def.especial === "temp") {
      const K = de === "°C" ? x + 273.15 : de === "K" ? x : (x - 32) * 5 / 9 + 273.15;
      if (K < 0) { error("un-res", "Por debajo del cero absoluto."); return; }
      filas = [["°C", sig(K - 273.15, 6)], ["K", sig(K, 6)], ["°F", sig((K - 273.15) * 9 / 5 + 32, 6)]];
    } else {
      const base = x * def.u[de];
      filas = Object.entries(def.u).map(([u, f]) => [u, sig(base / f, 6)]);
    }
    pintar("un-res", tabla(filas, ["Unidad", "Valor"]));
  }

  /* ---------------- 11. Conductividad y SDT ---------------- */
  const FAC_CE = { uS: 1, mS: 1000, dS: 1000, Sm: 10000 };
  function pCE() {
    return [
      fila(campo("ce-v", "Conductividad", "1413"), selector("ce-u", "Unidad", [["uS", "µS/cm"], ["mS", "mS/cm"], ["dS", "dS/m"], ["Sm", "S/m"]], "uS")),
      salida("ce-res"),
      sub("Sólidos disueltos totales"),
      fila(campo("ce-k", "Factor k (SDT = k · CE)", "0.64")),
      salida("ce-sdt"),
      sub("Compensación a 25 °C"),
      fila(campo("ce-t", "Temperatura del agua (°C)", "", "Ej. 22.5"), campo("ce-a", "Coeficiente α (%/°C)", "2.0")),
      salida("ce-t-res"),
      sub("Patrones de KCl a 25 °C"),
      tabla(KCL_25.map(([m, ce]) => [`${m} mol/L`, `${sig(ce, 5)} µS/cm`, `${U.fmt(m * PESOS.K + m * PESOS.Cl, 4)} g/L`]), ["KCl", "Conductividad", "Masa a pesar"]),
      nota("Seque el KCl a 105 °C y use agua desionizada (< 2 µS/cm)."),
    ];
  }
  function cCE() {
    const x = v("ce-v");
    if (x == null || Number.isNaN(x)) { error("ce-res", "Escriba la conductividad."); return; }
    const us = x * FAC_CE[g("ce-u").value];
    pintar("ce-res", tabla([["µS/cm", sig(us, 5)], ["mS/cm", sig(us / 1000, 5)], ["dS/m", sig(us / 1000, 5)], ["S/m", sig(us / 1e4, 5)]]));
    const k = v("ce-k") ?? 0.64;
    pintar("ce-sdt", linea(`SDT ≈ ${sig(us * k)} mg/L (k = ${sig(k)}; intervalo típico k = 0.55 a 0.75: ${sig(us * 0.55)} a ${sig(us * 0.75)} mg/L). Fuerza iónica estimada (Russell, I ≈ 1.6 × 10⁻⁵ · CE): ${sig(1.6e-5 * us * 1000)} mmol/L.`));
    const t = v("ce-t"), a = v("ce-a") ?? 2;
    if (t == null || Number.isNaN(t)) pintar("ce-t-res", nota("Escriba la temperatura del agua para compensar a 25 °C."));
    else pintar("ce-t-res", linea(`CE a 25 °C = ${sig(us / (1 + (a / 100) * (t - 25)))} µS/cm (CE₂₅ = CE / [1 + α(T − 25)], α = ${sig(a)} %/°C).`));
  }

  /* ======================= Registro de calculadoras ======================= */
  const CALCS = [
    ["masa", "Masa molar", pMasa, cMasa],
    ["prep", "Preparar soluciones", pPrep, cPrep],
    ["conc", "Concentraciones", pConc, cConc],
    ["dil", "Diluciones", pDil, cDil],
    ["est", "Estequiometría", pEst, cEst],
    ["ph", "pH y amortiguadores", pPH, cPH],
    ["gas", "Gases ideales", pGas, cGas],
    ["tit", "Titulación", pTit, cTit],
    ["beer", "Beer-Lambert", pBeer, cBeer],
    ["uni", "Unidades", pUni, cUni],
    ["ce", "Conductividad y SDT", pCE, cCE],
  ];
  let activa = null;
  function mostrar(clave) {
    const c = CALCS.find((x) => x[0] === clave) || CALCS[0];
    activa = c;
    document.querySelectorAll("#calc-nav button").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.calc === c[0])));
    const cont = g("calc-panel");
    if (!cont.dataset.hecho || cont.dataset.hecho !== c[0]) {
      cont.replaceChildren(h("h3", { class: "calc-tit" }, c[1]), ...c[2]());
      cont.dataset.hecho = c[0];
      if (c[0] === "uni") unCat = null;
      if (c[0] === "est") estUltima = null;
      if (c[0] === "masa") mmUltimo = null;
    }
    try { c[3](); } catch (e) { console.error(e); }
    U.guardar("sdrt2_calc", c[0]);
  }
  C.abrir = () => mostrar(U.leer("sdrt2_calc", "masa"));
  function iniciar() {
    const nav = g("calc-nav"), panel = g("calc-panel");
    if (!nav || !panel) return;
    nav.replaceChildren(...CALCS.map(([k, t]) => {
      const b = h("button", { type: "button", role: "tab", "data-calc": k, "aria-selected": "false" }, t);
      b.addEventListener("click", () => mostrar(k));
      return b;
    }));
    const correr = (e) => { if (activa) { try { activa[3](e); } catch (err) { console.error(err); } } };
    panel.addEventListener("input", correr);
    panel.addEventListener("change", (e) => { if (e.target.tagName === "SELECT") correr(e); });
    panel.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.tagName === "INPUT") e.preventDefault(); });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", iniciar); else iniciar();
})(window.SDRT);
