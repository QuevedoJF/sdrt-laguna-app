/* =========================================================================
   SDRT · Asistente "Conectar el nodo a internet" (pensado para el celular)
   Forma rápida: hotspot de fábrica (el nodo lo reconoce solo, ver Config.h).
   Otra red: código QR de la etiqueta → página del nodo (192.168.4.1).
   Mientras está abierto, revisa ThingSpeak y avisa cuando llega la primera lectura.
   ========================================================================= */
(function (S) {
  "use strict";
  const U = S.u, h = U.h;
  const $ = (q) => document.querySelector(q);

  // Deben coincidir con Config::RED_RESPALDO_SSID / RED_RESPALDO_PASS del firmware
  const HOTSPOT = { ssid: "SDRT-Internet", pass: "lagunasdrt" };
  const RED_NODO = { 1: "SDRT-1-Conductividad", 2: "SDRT-2-Multisensor" };
  const EN_LINEA_MS = 90e3;

  let sis = 1, temporizador = null, abiertoEn = 0;

  function copiar(texto, boton) {
    const listo = () => { const t = boton.textContent; boton.textContent = "Copiado"; setTimeout(() => { boton.textContent = t; }, 1400); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(texto).then(listo, () => {});
    else {
      const a = h("textarea", { style: "position:fixed;opacity:0" }); a.value = texto; document.body.append(a); a.select();
      try { document.execCommand("copy"); listo(); } catch (e) { /* nada */ }
      a.remove();
    }
  }
  function dato(etq, valor) {
    const b = h("button", { type: "button", class: "btn chico cn-copiar", onclick: (e) => copiar(valor, e.currentTarget) }, "Copiar");
    return h("div", { class: "cn-dato" }, h("span", {}, etq), h("b", {}, valor), b);
  }

  function pintar() {
    const nombre = (S.config().canales[sis] || {}).nombre || `Sistema ${sis}`;
    $("#cn-sis-nombre").textContent = nombre;
    $("#cn-red-nodo").textContent = RED_NODO[sis];
    $$("#cn-sis button").forEach((b) => b.setAttribute("aria-selected", String(+b.dataset.sis === sis)));
    const datos = $("#cn-hotspot");
    datos.replaceChildren(dato("Nombre de la red", HOTSPOT.ssid), dato("Contraseña", HOTSPOT.pass));
  }
  const $$ = (q) => Array.from(document.querySelectorAll(q));

  function estado(e, txt) {
    const el = $("#cn-estado");
    el.className = "cn-estado " + e;
    el.replaceChildren(h("span", { class: "punto " + (e === "ok" ? "ok" : e === "esp" ? "lento" : "") }), h("span", {}, txt));
  }
  async function revisar() {
    let p;
    try { p = await S.ts.pulso(sis); } catch (e) { estado("esp", "Este celular no tiene internet en este momento. Si está conectado a la red del nodo, es normal: vuelva a sus datos o a su WiFi para ver el resultado."); return; }
    const u = p && p.filas && p.filas[p.filas.length - 1];
    const edad = u ? Date.now() - u.t : Infinity;
    if (edad <= EN_LINEA_MS) {
      estado("ok", `¡Listo! El nodo está en línea: última lectura hace ${U.duracion(edad)}.`);
    } else {
      const seg = Math.round((Date.now() - abiertoEn) / 1000);
      estado("esp", u ? `Esperando lecturas nuevas del nodo… (última hace ${U.duracion(edad)}; revisando cada 10 s, ${seg} s)` : `Esperando la primera lectura del nodo… (revisando cada 10 s, ${seg} s)`);
    }
  }

  S.conectar = {
    abrir(s) {
      const E = S.app && S.app.estado;
      sis = s || (E && E.vista !== "comp" ? Number(E.vista) : 1) || 1;
      abiertoEn = Date.now();
      pintar();
      estado("esp", "Revisando…");
      $("#dlg-conectar").showModal();
      revisar();
      clearInterval(temporizador);
      temporizador = setInterval(revisar, 10000);
    },
  };

  function iniciar() {
    const d = $("#dlg-conectar");
    if (!d) return;
    d.addEventListener("close", () => clearInterval(temporizador));
    $$("#cn-sis button").forEach((b) => b.addEventListener("click", () => { sis = +b.dataset.sis; pintar(); revisar(); }));
    $$("[data-conectar]").forEach((b) => b.addEventListener("click", () => {
      $$(".pop-panel").forEach((x) => x.classList.add("oculto"));
      const hb = $("#btn-herr"); if (hb) hb.setAttribute("aria-expanded", "false");
      S.conectar.abrir();
    }));
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", iniciar); else iniciar();
})(window.SDRT);
