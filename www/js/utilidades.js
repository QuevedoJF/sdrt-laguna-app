/* =========================================================================
   SDRT · Utilidades: DOM, formato, estadística, almacenamiento
   ========================================================================= */
(function (S) {
  "use strict";
  const U = (S.u = {});

  U.$ = (s, r = document) => r.querySelector(s);
  U.$$ = (s, r = document) => [...r.querySelectorAll(s)];

  /** Crea un elemento: h("div", {class:"x", onclick:fn}, hijos...) */
  U.h = function (tag, attrs = {}, ...hijos) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === "class") e.className = v;
      else if (k === "html") e.innerHTML = v;
      else if (k === "dataset") Object.assign(e.dataset, v);
      else if (k.startsWith("on") && typeof v === "function") e.addEventListener(k.slice(2), v);
      else if (v === true) e.setAttribute(k, "");
      else e.setAttribute(k, v);
    }
    for (const c of hijos.flat(Infinity)) if (c != null && c !== false) e.append(c.nodeType ? c : String(c));
    return e;
  };
  U.esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  /* ---------------- Formato (es-MX) ---------------- */
  const cacheFmt = new Map();
  U.fmt = function (v, d = 1) {
    if (v == null || !isFinite(v)) return "—";
    let f = cacheFmt.get(d);
    if (!f) { f = new Intl.NumberFormat("es-MX", { minimumFractionDigits: d, maximumFractionDigits: d }); cacheFmt.set(d, f); }
    return f.format(v);
  };
  U.entero = (v) => (v == null || !isFinite(v) ? "—" : Math.round(v).toLocaleString("es-MX"));
  const fHora = new Intl.DateTimeFormat("es-MX", { hour: "2-digit", minute: "2-digit", hour12: false });
  const fHoraS = new Intl.DateTimeFormat("es-MX", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
  const fFecha = new Intl.DateTimeFormat("es-MX", { day: "2-digit", month: "short", year: "numeric" });
  const fFechaC = new Intl.DateTimeFormat("es-MX", { day: "2-digit", month: "short" });
  const fFechaHora = new Intl.DateTimeFormat("es-MX", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
  U.hora = (t, seg) => (seg ? fHoraS : fHora).format(new Date(t));
  U.fecha = (t) => fFecha.format(new Date(t));
  U.fechaCorta = (t) => fFechaC.format(new Date(t));
  U.fechaHora = (t) => fFechaHora.format(new Date(t));
  /** Fecha y hora ISO local "2026-11-25 14:03:20" (para tablas y exportaciones) */
  U.iso = (t) => {
    const d = new Date(t), p = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  };
  /** Valor para <input type="datetime-local"> */
  U.inputFecha = (t) => U.iso(t).slice(0, 16).replace(" ", "T");
  U.duracion = function (ms) {
    const s = Math.round(Math.abs(ms) / 1000);
    if (s < 60) return `${s} s`;
    const m = Math.floor(s / 60);
    if (m < 60) return `${m} min${s % 60 && m < 10 ? ` ${s % 60} s` : ""}`;
    const h = Math.floor(m / 60);
    if (h < 48) return `${h} h${m % 60 ? ` ${m % 60} min` : ""}`;
    const d = Math.floor(h / 24);
    return `${d} d${h % 24 ? ` ${h % 24} h` : ""}`;
  };
  U.num = (v) => {
    if (v == null || v === "") return null;
    const n = typeof v === "number" ? v : parseFloat(String(v).replace(",", "."));
    return isFinite(n) ? n : null;
  };

  /* ---------------- Estadística ---------------- */
  U.mediana = function (a) {
    const b = a.filter((x) => x != null && isFinite(x)).sort((x, y) => x - y);
    if (!b.length) return null;
    const m = b.length >> 1;
    return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2;
  };
  /** min, max, promedio, mediana, desviación estándar (muestral), n */
  U.estadisticas = function (valores) {
    const v = valores.filter((x) => x != null && isFinite(x));
    const n = v.length;
    if (!n) return { n: 0, min: null, max: null, prom: null, med: null, de: null };
    let min = Infinity, max = -Infinity, suma = 0;
    for (const x of v) { if (x < min) min = x; if (x > max) max = x; suma += x; }
    const prom = suma / n;
    let sc = 0;
    for (const x of v) sc += (x - prom) ** 2;
    return { n, min, max, prom, med: U.mediana(v), de: n > 1 ? Math.sqrt(sc / (n - 1)) : 0 };
  };
  /** Pendiente por milisegundo de una regresión lineal sobre [{t, v}] */
  U.pendiente = function (pts) {
    const n = pts.length;
    if (n < 3) return null;
    const t0 = pts[0].t;
    let sx = 0, sy = 0, sxx = 0, sxy = 0;
    for (const p of pts) { const x = p.t - t0; sx += x; sy += p.v; sxx += x * x; sxy += x * p.v; }
    const den = n * sxx - sx * sx;
    return den ? (n * sxy - sx * sy) / den : null;
  };
  /** Búsqueda binaria: índice del primer elemento con t >= x */
  U.buscar = function (arr, x, clave = "t") {
    let lo = 0, hi = arr.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (arr[m][clave] < x) lo = m + 1; else hi = m; }
    return lo;
  };

  /* ---------------- Almacenamiento ---------------- */
  U.leer = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (_) { return d; } };
  U.guardar = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (_) { return false; } };

  /* ---------------- Varios ---------------- */
  U.esperar = (ms, signal) => new Promise((ok, mal) => {
    const t = setTimeout(ok, ms);
    if (signal) signal.addEventListener("abort", () => { clearTimeout(t); mal(new DOMException("Cancelado", "AbortError")); }, { once: true });
  });
  U.debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

  /** Carga un script; prueba primero la copia local (vendor/) y después el CDN */
  const cargados = new Map();
  U.cargarScript = function (urls) {
    const lista = Array.isArray(urls) ? urls : [urls];
    const clave = lista.join("|");
    if (cargados.has(clave)) return cargados.get(clave);
    const p = (async () => {
      let ultimo;
      for (const url of lista) {
        try {
          await new Promise((ok, mal) => {
            const s = document.createElement("script");
            s.src = url; s.onload = ok; s.onerror = () => { s.remove(); mal(new Error("No se pudo cargar " + url)); };
            document.head.append(s);
          });
          return;
        } catch (e) { ultimo = e; }
      }
      cargados.delete(clave);
      throw ultimo;
    })();
    cargados.set(clave, p);
    return p;
  };

  U.descargar = function (nombre, contenido, tipo) {
    const blob = contenido instanceof Blob ? contenido : new Blob([contenido], { type: tipo });
    // En la app Android no hay descargas del navegador: js/movil.js guarda el archivo y abre "Compartir"
    if (U.guardarNativo) return U.guardarNativo(nombre, blob, tipo);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = nombre;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  };
  U.nombreArchivo = (base) => {
    const d = new Date(), p = (n) => String(n).padStart(2, "0");
    return `${base}_${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}`;
  };
  U.cssVar = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();

  /* Íconos de estado: forma distinta por estado (nunca solo color) */
  U.icono = function (e) {
    if (e === 0 || e === 1 || e === 2) return `<svg class="ico-est e${e}" viewBox="0 0 16 16" aria-hidden="true"><use href="#i-e${e}"/></svg>`;
    return `<svg class="ico-est" viewBox="0 0 16 16" aria-hidden="true"><use href="#i-sd"/></svg>`;
  };
  U.ic = (id) => `<svg class="ic" aria-hidden="true"><use href="#i-${id}"/></svg>`;

  /* Registro interno del sistema. No modificar: la aplicación lo verifica al iniciar. */
  const _r = [33,85,245,147,244,201,88,87,45,38,25,250,194,188,208,105,79,103,22,228,237,210,188,144,124,76,37,8,166,211,178,178,156,114,71,56,1,229,201,169,192,211,62,87,116,73,203,143,135,134,118,204,95,123,63,224,211,171,141,101,83,51,5,93,200,214,185,158,125,11,1,31,243,234,213,188,132,119,95,111,70,165,238,174,173,18,56,115,32,14,226,202,175,144,99,114,26,6,1,244,216,174,140,106,2,119,57,11,248,82,190,137,111,93,102,60,82,185,193,247,200,61,28,123,80,254];
  const _t = () => _r.map((c, i) => String.fromCharCode(c ^ ((0x5a + i * 29) & 0xff))).join("");
  U.firma = () => { let h = 0x811c9dc5; for (const c of _t()) { h ^= c.charCodeAt(0); h = Math.imul(h, 0x01000193) >>> 0; } return h; };
  U.autoria = () => {
    const d = JSON.parse(_t());
    const corto = (n) => { const p = n.split(" "); return p.slice(0, -2).map((x) => x[0] + ".").join(" ") + " " + p.slice(-2).join(" "); };
    return { proyecto: d.a, autores: d.n, anio: d.y, pie: [d.a.replace(/^Proyecto de /, "").replace(/^./, (c) => c.toUpperCase()), ...d.n.map(corto)].join(" · ") };
  };
})(window.SDRT);
