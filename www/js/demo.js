/* =========================================================================
   SDRT · Datos de ejemplo (simulados)
   Sirven para probar la interfaz mientras los canales no tienen datos.
   Son deterministas (la misma hora da el mismo valor) e incluyen alertas,
   cortes de transmisión, señal débil y reinicios del nodo.
   SIEMPRE se marcan en pantalla y en las exportaciones como "DATOS DE EJEMPLO".
   ========================================================================= */
(function (S) {
  "use strict";
  const H = 3600e3, D = 24 * H, PASO = 20e3;
  const ORIGEN = Date.UTC(2025, 9, 1);           // inicio de la simulación
  const CICLO = 2.6 * D;                          // cada ciclo termina en un reinicio
  const OFF = { 1: 0, 2: 7000 };
  const REF = { 1: { ce: 250 }, 2: { ce: 420, nivel: 50 } };

  function hash(n) {
    n = Math.imul((n | 0) ^ 0x9e3779b9, 0x85ebca6b); n ^= n >>> 13;
    n = Math.imul(n, 0xc2b2ae35); n ^= n >>> 16;
    return (n >>> 0) / 4294967296;
  }
  const ruido = (k, s) => hash(k * 31 + s * 7919) - 0.5;
  const campana = (t, c, sigma) => Math.exp(-0.5 * ((t - c) / sigma) ** 2);

  function enCorte(t, s) {
    const rel = t - ORIGEN;
    // apagón corto al inicio de cada ciclo (reinicio)
    if (rel % CICLO < 4 * 60e3) return "energia";
    const w = Math.floor(rel / (3 * H));
    if (hash(w * 7 + s) < 0.06) {
      const ini = w * 3 * H + hash(w * 11 + s) * 2 * H;
      const dur = (8 + hash(w * 17 + s) * 32) * 60e3;
      if (rel >= ini && rel < ini + dur) return "wifi";
    }
    return null;
  }

  function evento(t, s, periodo, prob, semilla) {
    const e = Math.floor((t - ORIGEN) / periodo);
    if (hash(e * 13 + s * 101 + semilla) >= prob) return 0;
    const centro = ORIGEN + e * periodo + periodo / 2;
    const amp = hash(e * 3 + s + semilla);
    return { f: campana(t, centro, periodo / 7), amp };
  }

  function estCE(ce, ref) {
    const p = (100 * Math.abs(ce - ref)) / ref;
    return p > 25 ? 2 : p > 10 ? 1 : 0;
  }

  function valores(t, s, k, suave) {
    const n = suave ? 0.25 : 1;
    const dia = Math.sin((2 * Math.PI * (t - 6 * H)) / D);
    const lento = Math.sin((2 * Math.PI * t) / (9 * D));
    const wr = Math.floor((t - ORIGEN) / (3 * H));
    const debil = hash(wr * 5 + s + 300) < 0.1;
    const rssi = Math.round((debil ? -84 : -63) + 4 * Math.sin((2 * Math.PI * t) / (5 * H)) + ruido(k, s + 9) * 6 * n);
    if (s === 1) {
      const ev = evento(t, 1, 6 * H, 0.14, 0);
      const ce = REF[1].ce * (1 + 0.03 * dia + 0.02 * lento + (ev ? (0.08 + 0.26 * ev.amp) * ev.f : 0)) + ruido(k, 1) * 3 * n;
      const cev = (ce - 3.69) / 1012.9 + ruido(k, 2) * 0.002 * n;
      return { ce, cev, turb: null, ph: null, nivel: null, rssi, est: estCE(ce, REF[1].ce) };
    }
    const evq = evento(t, 2, 8 * H, 0.1, 50);
    const lluvia = evento(t, 2, 12 * H, 0.12, 90);
    const ce = REF[2].ce * (1 + 0.025 * dia + 0.015 * lento + (evq ? (0.06 + 0.22 * evq.amp) * evq.f : 0) - (lluvia ? 0.08 * lluvia.f : 0)) + ruido(k, 3) * 4 * n;
    const desvPh = evq ? (evq.amp > 0.5 ? 1 : -1) * (0.6 + 1.0 * evq.amp) * evq.f : 0;
    const ph = 7.45 + 0.22 * dia + desvPh + ruido(k, 4) * 0.05 * n;
    const nivel = REF[2].nivel + 1.2 * lento + (lluvia ? (3 + 6 * lluvia.amp) * lluvia.f : 0) + ruido(k, 5) * 0.4 * n;
    const turb = 3.1 - 0.12 * dia - (lluvia ? 0.9 * lluvia.f : 0) + ruido(k, 6) * 0.03 * n;
    const cev = (ce - 3.69) / 1012.9 + ruido(k, 7) * 0.002 * n;
    const ePh = ph >= 6.5 && ph <= 8.5 ? 0 : ph >= 6 && ph <= 9 ? 1 : 2;
    const dn = Math.abs(nivel - REF[2].nivel), eN = dn > 6 ? 2 : dn > 3 ? 1 : 0;
    return { ce, cev, turb, ph, nivel, rssi, est: Math.max(estCE(ce, REF[2].ce), ePh, eN) };
  }

  const r = (v, d) => (v == null ? null : Math.round(v * 10 ** d) / 10 ** d);
  function empacar(t, v, extra) {
    return { t, ce: r(v.ce, 1), cev: r(v.cev, 3), turb: r(v.turb, 3), ph: r(v.ph, 2), nivel: r(v.nivel, 1), est: v.est, rssi: v.rssi, st: "", ...extra };
  }

  function causa(v, s) {
    if (!v.est) return "";
    if (s === 1) return "CE:" + (v.est === 2 ? "ROJO" : "AMARILLO");
    const partes = [];
    if (estCE(v.ce, REF[2].ce)) partes.push("CE");
    if (v.ph < 6.5 || v.ph > 8.5) partes.push("pH");
    if (Math.abs(v.nivel - REF[2].nivel) > 3) partes.push("Nivel");
    return partes.join(", ");
  }

  S.demo = {
    activo: false,
    filas(s, inicio, fin, modo) {
      const ahora = Date.now();
      fin = Math.min(fin, ahora);
      inicio = Math.max(inicio, ORIGEN);
      const out = [];
      if (modo === "crudo") {
        const off = OFF[s];
        const k0 = Math.ceil((inicio - ORIGEN - off) / PASO), k1 = Math.floor((fin - ORIGEN - off) / PASO);
        for (let k = k0; k <= k1; k++) {
          const t = ORIGEN + off + k * PASO;
          if (enCorte(t, s)) continue;
          const rel = t - ORIGEN;
          const seq = Math.floor((rel % CICLO) / PASO) + 1;
          const v = valores(t, s, k, false);
          out.push(empacar(t, v, { id: k + 1, seq, st: causa(v, s) }));
        }
        return out;
      }
      const paso = S.MINUTOS_MODO[modo] * 60e3;
      for (let t = Math.ceil(inicio / paso) * paso; t <= fin; t += paso) {
        const c = t + paso / 2;
        if (enCorte(c, s) && enCorte(t, s)) continue;
        const k = Math.floor(t / PASO);
        const v = valores(c, s, k, true);
        v.est = Math.max(v.est, valores(t, s, k + 1, true).est, valores(t + paso - PASO, s, k + 2, true).est);
        out.push(empacar(t, v, { id: null, seq: null }));
      }
      return out;
    },
    pulso(s) {
      const ahora = Date.now();
      return {
        canal: { nombre: `Canal de ejemplo ${s}`, creado: ORIGEN, ultimoId: null },
        filas: this.filas(s, ahora - 45 * PASO, ahora, "crudo"),
      };
    },
  };
})(window.SDRT);
