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

  /** Convierte un registro de ThingSpeak en una fila compacta */
  function fila(f, agregado) {
    const est = num(f.field6);
    // Marca de mantenimiento que agrega el nodo al status: "... | mant:limpieza;cal ce m=.. b=.."
    const stCompleto = f.status || "", iM = stCompleto.indexOf(" | mant:");
    const st0 = iM >= 0 ? stCompleto.slice(0, iM) : stCompleto;
    return {
      t: Date.parse(f.created_at),
      id: agregado ? null : (f.entry_id ?? null),
      ce: num(f.field1), cev: num(f.field2), turb: num(f.field3), ph: num(f.field4),
      nivel: num(f.field5),
      // en promedios, el estado se redondea hacia arriba: si hubo alerta en el intervalo, se ve
      est: est == null ? null : agregado ? Math.min(2, Math.ceil(est - 1e-9)) : Math.round(est),
      rssi: num(f.field7),
      seq: agregado ? null : num(f.field8),
      // El nodo graba en "status" el registro de autoría cuando no hay alerta: se marca y no se muestra como causa
      st: /^\(c\) Proyecto de residencia/.test(st0) ? "" : st0,
      aut: /^\(c\) Proyecto de residencia/.test(st0),
      ...(iM >= 0 ? { mant: stCompleto.slice(iM + 8) } : {}),
    };
  }

  function usarProxy(canal, sistema) {
    if (!S.API_BASE || (sistema !== 1 && sistema !== 2)) return false;
    const base = S.CONFIG_BASE && S.CONFIG_BASE.canales && S.CONFIG_BASE.canales[sistema];
    const idBase = base ? String(base.id || "").trim() : "";
    const idAct = String(canal.id || "").trim();
    const claveAct = String(canal.clave || "").trim();
    return !claveAct && (!idAct || idAct === idBase);
  }

  async function pedirJSON(canal, params, signal, sistema = null) {
    const porProxy = usarProxy(canal, sistema);
    const id = String(canal.id || "").trim();
    if (!porProxy && !/^\d+$/.test(id)) throw new ErrorTS("canal", "El Channel ID no es válido. Revíselo en Configuración.");
    if ((S.u.firma() ^ 0x5a5a5a5a) >>> 0 !== 0x67357e8f) throw new ErrorTS("servidor", "No se pudo validar el sistema (código 7).");
    const p = new URLSearchParams(params);
    if (!porProxy && canal.clave) p.set("api_key", String(canal.clave).trim());
    const url = porProxy
      ? `${S.API_BASE}/api/thingspeak/${sistema}/feeds?${p}`
      : `${BASE}${encodeURIComponent(id)}/feeds.json?${p}`;
    let ultimo;
    for (let intento = 0; intento < 3; intento++) {
      if (intento) await U.esperar(700 * 2 ** (intento - 1), signal);
      let r;
      try { r = await fetch(url, { cache: "no-store", signal }); }
      catch (e) {
        if (e.name === "AbortError") throw e;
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
      const dias = [];
      for (let d = Math.floor(desde / DIA) * DIA; d <= fin; d += DIA) dias.push(d);
      if (!dias.length || desde > fin) return { filas: [], modo, fallidos: 0, total: 0, desdeCache: 0 };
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
      return {
        canal: { nombre: j.channel?.name || "", creado: Date.parse(j.channel?.created_at) || null, ultimoId: j.channel?.last_entry_id ?? null },
        filas: j.feeds.map((f) => fila(f, false)).filter((f) => isFinite(f.t)).sort((a, b) => a.t - b.t),
      };
    },

    /** Número de la última lectura del canal (consulta ligera para saber si llegó algo nuevo) */
    async ultimoId(sistema, signal) {
      if (S.demo.activo) return null;
      const canal = S.config().canales[sistema];
      const j = await pedirJSON(canal, { results: "1" }, signal, sistema);
      return j.channel?.last_entry_id ?? null;
    },

    /** Prueba de conexión de un canal (desde Configuración) */
    async probar(id, clave, sistema = null) {
      const sis = sistema || (String(id).trim() === String(S.CONFIG_BASE.canales[1].id) ? 1 : String(id).trim() === String(S.CONFIG_BASE.canales[2].id) ? 2 : null);
      const j = await pedirJSON({ id, clave }, { results: "1", timezone: "UTC" }, undefined, sis);
      const f = j.feeds[0];
      return { nombre: j.channel?.name || `Canal ${id}`, ultimo: f ? Date.parse(f.created_at) : null, total: j.channel?.last_entry_id ?? 0 };
    },

    olvidarAbiertos() { abiertos.clear(); },
  };
})(window.SDRT);
