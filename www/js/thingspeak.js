/* =========================================================================
   SDRT · Cliente de la API REST de ThingSpeak
   - ThingSpeak entrega como máximo 8 000 registros por consulta.
   - Se pide por bloques de un día UTC (≈4 320 envíos a 16 s): cada bloque
     cabe en una consulta, tanto en crudo como con average=10/60.
   - Si un bloque llega lleno (8 000), se parte en dos y se vuelve a pedir.
   - Los bloques de días cerrados se guardan en IndexedDB (SDRT.cache);
     el día en curso se completa de forma incremental (solo lo nuevo).
   ========================================================================= */
(function (S) {
  "use strict";
  const U = S.u;
  const BASE = "https://api.thingspeak.com/channels/";
  const DIA = 864e5;
  const MAX = 8000;
  const PARALELO = 4;
  const abiertos = new Map(); // bloques del día en curso, solo en memoria

  class ErrorTS extends Error {
    constructor(tipo, mensaje) { super(mensaje); this.tipo = tipo; }
  }
  S.ErrorTS = ErrorTS;

  const utc = (t) => new Date(t).toISOString().slice(0, 19).replace("T", " ");
  const num = (v) => { if (v == null || v === "") return null; const n = +v; return isFinite(n) ? n : null; };

  /** Calcula el estado global alineado con controlarSistema() de Codigo_General_Maestro.ino */
  function calcularEstadoMaestro(turb, bat, vbat, ph) {
    const c = S.CONFIG_BASE || {};
    const tRojo = (c.turb && c.turb.rojo) || 100;
    const tAmarillo = (c.turb && c.turb.amarillo) || 75;
    const bRojo = (c.bat && c.bat.rojo) || 10;
    const bAmarillo = (c.bat && c.bat.amarillo) || 20;
    const phVMin = (c.ph && c.ph.verdeMin) || 6.5;
    const phVMax = (c.ph && c.ph.verdeMax) || 8.5;
    const phAMin = (c.ph && c.ph.amarilloMin) || 6.0;
    const phAMax = (c.ph && c.ph.amarilloMax) || 9.0;
    const causas = [];
    let est = 0;
    const batConectada = bat != null && (vbat == null || vbat >= 4.5);
    if (batConectada && bat >= 0 && bat <= 100) {
      if (bat <= bRojo) { est = 2; causas.push("Batería crítica"); }
      else if (bat <= bAmarillo) { est = Math.max(est, 1); causas.push("Batería baja"); }
    }
    if (turb != null && turb >= 0 && turb <= 1000) {
      if (turb >= tRojo) { est = 2; causas.push("Turbidez crítica"); }
      else if (turb >= tAmarillo) { est = Math.max(est, 1); causas.push("Turbidez alerta"); }
    }
    if (ph != null && ph >= 1 && ph <= 13) {
      if (ph < phAMin || ph > phAMax) { est = 2; causas.push("pH crítico"); }
      else if (ph < phVMin || ph > phVMax) { est = Math.max(est, 1); causas.push("pH alerta"); }
    }
    return { est: (turb == null && bat == null && ph == null) ? null : est, causa: causas.join(", ") };
  }

  /** Convierte un registro de ThingSpeak (3 sensores + batería 2×18650) en una fila compacta */
  function fila(f, agregado) {
    const turb = num(f.field1);
    const bat = num(f.field2);
    const ce = num(f.field3);
    const ph = num(f.field4);
    const vbat = num(f.field5);
    const estRaw = num(f.field6);
    const calc = calcularEstadoMaestro(turb, bat, vbat, ph);
    const est = estRaw != null
      ? (agregado ? Math.min(2, Math.ceil(estRaw - 1e-9)) : Math.round(estRaw))
      : calc.est;
    const stCompleto = f.status || "", iM = stCompleto.indexOf(" | mant:");
    const st0 = iM >= 0 ? stCompleto.slice(0, iM) : stCompleto;
    const stLimpio = /^\(c\) Proyecto de residencia/.test(st0) ? "" : st0;
    return {
      t: Date.parse(f.created_at),
      id: agregado ? null : (f.entry_id ?? null),
      turb,
      bat,
      vbat,
      ce,
      ph,
      cev: null,
      est,
      rssi: null,
      seq: null,
      st: stLimpio || calc.causa,
      aut: /^\(c\) Proyecto de residencia/.test(st0),
      ...(iM >= 0 ? { mant: stCompleto.slice(iM + 8) } : {}),
    };
  }

  function usarProxy(canal, sistema) {
    if (!S.API_BASE || sistema !== 2) return false;
    const base = S.CONFIG_BASE && S.CONFIG_BASE.canales && S.CONFIG_BASE.canales[2];
    const idBase = base ? String(base.id || "").trim() : "";
    const idAct = String(canal.id || "").trim();
    const claveAct = String(canal.clave || "").trim();
    return !claveAct && (!idAct || idAct === idBase);
  }

  function fetchConTimeout(url, signal, timeoutMs) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(new DOMException("Timeout", "TimeoutError")), timeoutMs);
    const onAbort = () => ctrl.abort(signal.reason);
    if (signal) {
      if (signal.aborted) { clearTimeout(timer); ctrl.abort(signal.reason); }
      else signal.addEventListener("abort", onAbort, { once: true });
    }
    return fetch(url, { cache: "no-store", signal: ctrl.signal }).finally(() => {
      clearTimeout(timer);
      if (signal) signal.removeEventListener("abort", onAbort);
    });
  }

  async function intentarUrl(url, id, signal, timeoutMs) {
    let ultimo;
    for (let intento = 0; intento < 2; intento++) {
      if (intento) await U.esperar(500, signal);
      let r;
      try { r = await fetchConTimeout(url, signal, timeoutMs); }
      catch (e) {
        if (signal && signal.aborted) throw e;
        ultimo = new ErrorTS("red", "No hay conexión a internet o ThingSpeak no responde.");
        continue;
      }
      if (r.status === 404) throw new ErrorTS("canal", `El canal ${id} no existe. Revise el Channel ID.`);
      if (r.status === 400 || r.status === 401 || r.status === 403) throw new ErrorTS("clave", `El canal ${id} es privado y la Read API Key falta o no es correcta.`);
      if (r.status === 429 || r.status >= 500) { ultimo = new ErrorTS("servidor", `ThingSpeak respondió con error ${r.status}.`); continue; }
      if (!r.ok) throw new ErrorTS("servidor", `ThingSpeak respondió con error ${r.status}.`);
      const texto = await r.text();
      if (texto.trim() === "-1") throw new ErrorTS("clave", `El canal ${id} es privado y la Read API Key falta o no es correcta.`);
      let j;
      try { j = JSON.parse(texto); } catch (_) { ultimo = new ErrorTS("servidor", "ThingSpeak devolvió una respuesta no válida."); continue; }
      if (!j || !Array.isArray(j.feeds)) throw new ErrorTS("clave", `El canal ${id} es privado y la Read API Key falta o no es correcta.`);
      return j;
    }
    throw ultimo;
  }

  async function pedirJSON(canal, params, signal, sistema = null) {
    const puedeProxy = usarProxy(canal, sistema);
    const id = String(canal.id || "").trim();
    if (!puedeProxy && !/^\d+$/.test(id)) throw new ErrorTS("canal", "El Channel ID no es válido. Revíselo en Configuración.");
    if ((S.u.firma() ^ 0x5a5a5a5a) >>> 0 !== 0x67357e8f) throw new ErrorTS("servidor", "No se pudo validar el sistema (código 7).");
    const p = new URLSearchParams(params);
    if (canal.clave) p.set("api_key", String(canal.clave).trim());

    // Opción A: lectura directa rápida a ThingSpeak (<300 ms) sin esperar el cold start de Render.
    // Si el canal aún está privado (error "clave"), cae automáticamente al proxy de Render como respaldo.
    if (/^\d+$/.test(id)) {
      const urlDirecta = `${BASE}${encodeURIComponent(id)}/feeds.json?${p}`;
      try {
        return await intentarUrl(urlDirecta, id, signal, 8000);
      } catch (e) {
        if ((signal && signal.aborted) || !puedeProxy || e.tipo === "canal") throw e;
      }
    }
    const urlProxy = `${S.API_BASE}/api/thingspeak/${sistema}/feeds?${p}`;
    return intentarUrl(urlProxy, id, signal, 25000);
  }

  /** Pide [a, b] (ms) y parte el intervalo si llega lleno */
  async function pedirIntervalo(canal, a, b, modo, signal, prof = 0, sistema = null) {
    const params = { start: utc(a), end: utc(b), timezone: "UTC", results: String(MAX), status: "true" };
    if (modo !== "crudo") params.average = String(S.MINUTOS_MODO[modo]);
    const j = await pedirJSON(canal, params, signal, sistema);
    const filas = j.feeds.map((f) => fila(f, modo !== "crudo")).filter((f) => isFinite(f.t));
    if (modo === "crudo" && j.feeds.length >= MAX && b - a > 60e3 && prof < 8) {
      const m = Math.floor((a + b) / 2000) * 1000;
      const [x, y] = await Promise.all([
        pedirIntervalo(canal, a, m, modo, signal, prof + 1, sistema),
        pedirIntervalo(canal, m + 1000, b, modo, signal, prof + 1, sistema),
      ]);
      return x.concat(y);
    }
    return filas;
  }

  function unir(a, b) {
    const vistos = new Set(a.map((f) => f.id ?? f.t));
    const out = a.concat(b.filter((f) => !vistos.has(f.id ?? f.t)));
    out.sort((x, y) => x.t - y.t);
    return out;
  }

  async function bloque(canal, dia, modo, signal, sistema = null) {
    const ahora = Date.now();
    const fin = dia + DIA - 1000;
    const clave = `${canal.id}|${modo}|${new Date(dia).toISOString().slice(0, 10)}`;
    const cerrado = fin < ahora - 5 * 60e3;
    if (cerrado) {
      const c = await S.cache.get(clave);
      if (c && c.filas) return { filas: c.filas, cache: true };
      const filas = await pedirIntervalo(canal, dia, fin, modo, signal, 0, sistema);
      await S.cache.set(clave, { filas, guardado: ahora });
      abiertos.delete(clave);
      return { filas, cache: false };
    }
    // día en curso
    const prev = abiertos.get(clave);
    if (prev && modo === "crudo") {
      const desde = prev.filas.length ? prev.filas[prev.filas.length - 1].t + 1000 : dia;
      const nuevas = await pedirIntervalo(canal, desde, Math.min(fin, ahora + 60e3), modo, signal, 0, sistema);
      prev.filas = unir(prev.filas, nuevas);
      prev.cuando = ahora;
      return { filas: prev.filas, cache: false };
    }
    if (prev && ahora - prev.cuando < 4 * 60e3) return { filas: prev.filas, cache: true };
    const filas = await pedirIntervalo(canal, dia, Math.min(fin, ahora + 60e3), modo, signal, 0, sistema);
    abiertos.set(clave, { filas, cuando: ahora });
    return { filas, cache: false };
  }

  async function enParalelo(tareas, n, alAvanzar) {
    const res = new Array(tareas.length);
    let i = 0, hechas = 0;
    async function trabajador() {
      while (i < tareas.length) {
        const k = i++;
        try { res[k] = { ok: true, v: await tareas[k]() }; }
        catch (e) { if (e.name === "AbortError") throw e; res[k] = { ok: false, e }; }
        hechas++;
        if (alAvanzar) alAvanzar(hechas, tareas.length);
      }
    }
    await Promise.all(Array.from({ length: Math.min(n, tareas.length) }, trabajador));
    return res;
  }

  S.ts = {
    /**
     * Lecturas de un sistema entre inicio y fin (ms).
     * @returns {filas, modo, fallidos, total, desdeCache}
     */
    async obtener(sistema, inicio, fin, modo, { signal, progreso, creado } = {}) {
      const canal = S.config().canales[sistema];
      if (S.demo.activo) return { filas: S.demo.filas(sistema, inicio, fin, modo), modo, fallidos: 0, total: 1, desdeCache: 0 };
      let desde = inicio;
      if (creado && creado > desde) desde = creado - 60e3;
      if (desde > fin) return { filas: [], modo, fallidos: 0, total: 0, desdeCache: 0 };
      // Para rangos cortos en crudo (<= 24 h), pedir la ventana exacta en 1 sola consulta rápida
      // (evita descargar 2 días UTC completos cuando se cruza la medianoche UTC).
      if (modo === "crudo" && fin - desde <= DIA) {
        const filas = await pedirIntervalo(canal, desde, fin, modo, signal, 0, sistema);
        filas.sort((a, b) => a.t - b.t);
        if (S.cache && filas.length) S.cache.set(`snap|${canal.id}|${sistema}`, { filas: filas.slice(-400), guardado: Date.now() }).catch(() => {});
        return { filas, modo, fallidos: 0, total: 1, desdeCache: 0 };
      }
      const dias = [];
      for (let d = Math.floor(desde / DIA) * DIA; d <= fin; d += DIA) dias.push(d);
      if (!dias.length) return { filas: [], modo, fallidos: 0, total: 0, desdeCache: 0 };
      const res = await enParalelo(dias.map((d) => () => bloque(canal, d, modo, signal, sistema)), PARALELO, progreso);
      const malos = res.filter((r) => !r.ok);
      if (malos.length === res.length) throw malos[0].e;
      // si el error es de clave o canal, no tiene caso mostrar datos parciales
      const grave = malos.find((r) => r.e && (r.e.tipo === "clave" || r.e.tipo === "canal"));
      if (grave) throw grave.e;
      let filas = [];
      for (const r of res) if (r.ok) filas = filas.concat(r.v.filas);
      filas = filas.filter((f) => f.t >= inicio && f.t <= fin);
      filas.sort((a, b) => a.t - b.t);
      return { filas, modo, fallidos: malos.length, total: dias.length, desdeCache: res.filter((r) => r.ok && r.v.cache).length };
    },

    /** Últimos envíos (para el panel en vivo) y metadatos del canal */
    async pulso(sistema, signal) {
      if (S.demo.activo) return S.demo.pulso(sistema);
      const canal = S.config().canales[sistema];
      const j = await pedirJSON(canal, { results: "45", status: "true", timezone: "UTC" }, signal, sistema);
      const res = {
        canal: { nombre: j.channel?.name || "", creado: Date.parse(j.channel?.created_at) || null, ultimoId: j.channel?.last_entry_id ?? null },
        filas: j.feeds.map((f) => fila(f, false)).filter((f) => isFinite(f.t)).sort((a, b) => a.t - b.t),
      };
      if (S.cache && res.filas.length) S.cache.set(`pulso|${canal.id}|${sistema}`, { ...res, guardado: Date.now() }).catch(() => {});
      return res;
    },

    /** Lee la última instantánea guardada en IndexedDB para pintar de inmediato al recargar */
    async leerInstantanea(sistema) {
      if (!S.cache || S.demo.activo) return null;
      const canal = S.config().canales[sistema];
      if (!canal) return null;
      const [pulso, snap] = await Promise.all([
        S.cache.get(`pulso|${canal.id}|${sistema}`).catch(() => null),
        S.cache.get(`snap|${canal.id}|${sistema}`).catch(() => null),
      ]);
      return { pulso, snap };
    },

    /** Número de la última lectura del canal (consulta ligera para saber si llegó algo nuevo) */
    async ultimoId(sistema, signal) {
      if (S.demo.activo) return null;
      const canal = S.config().canales[sistema];
      const j = await pedirJSON(canal, { results: "1" }, signal, sistema);
      return j.channel?.last_entry_id ?? null;
    },

    /** Prueba de conexión del canal (desde Configuración) */
    async probar(id, clave, sistema = null) {
      const base2 = S.CONFIG_BASE && S.CONFIG_BASE.canales && S.CONFIG_BASE.canales[2];
      const sis = sistema || (base2 && String(id).trim() === String(base2.id) ? 2 : null);
      const j = await pedirJSON({ id, clave }, { results: "1", timezone: "UTC" }, undefined, sis);
      const f = j.feeds[0];
      return { nombre: j.channel?.name || `Canal ${id}`, ultimo: f ? Date.parse(f.created_at) : null, total: j.channel?.last_entry_id ?? 0 };
    },

    olvidarAbiertos() { abiertos.clear(); },
  };
})(window.SDRT);
