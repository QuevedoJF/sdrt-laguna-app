/* =========================================================================
   SDRT · Ajustes para el celular y la app Android
   1. Guardar archivos en la app (Excel, PDF, CSV): se guardan y se abre "Compartir"
   2. Botón Atrás de Android: cierra ventanas y menús en lugar de salir de la app
   3. Al volver a la app: actualiza los datos y revisa si hay versión nueva
   4. Deslizar hacia abajo para actualizar (pantallas táctiles)
   5. Tema de la pantalla: automático, claro u oscuro (Ajustes)
   ========================================================================= */
(function (S) {
  "use strict";
  const U = S.u;
  const $ = (q) => document.querySelector(q);
  const $$ = (q) => Array.from(document.querySelectorAll(q));
  const CAP = window.Capacitor;
  const NATIVA = !!(CAP && (CAP.isNativePlatform ? CAP.isNativePlatform() : CAP.platform && CAP.platform !== "web"));
  const plugin = (n) => (CAP && ((CAP.Plugins && CAP.Plugins[n]) || (CAP.registerPlugin && CAP.registerPlugin(n)))) || null;
  const toast = (t, ms) => { const el = $("#toast"); if (!el) return; el.textContent = t; el.classList.add("visible"); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove("visible"), ms || 3200); };

  /* ---------- 1. Archivos en la app ---------- */
  if (NATIVA) {
    const FS = plugin("Filesystem"), SH = plugin("Share");
    const aBase64 = (blob) => new Promise((ok, mal) => {
      const r = new FileReader();
      r.onload = () => ok(String(r.result).split(",")[1] || "");
      r.onerror = () => mal(r.error);
      r.readAsDataURL(blob);
    });
    if (FS && SH) {
      U.guardarNativo = async function (nombre, blob) {
        try {
          const limpio = String(nombre || "archivo").replace(/[\\/:*?"<>|]+/g, "_");
          const data = await aBase64(blob);
          const r = await FS.writeFile({ path: "compartir/" + limpio, data, directory: "CACHE", recursive: true });
          await SH.share({ title: limpio, url: r.uri, dialogTitle: "Guardar o enviar " + limpio });
        } catch (e) {
          // Cancelar el menú de compartir no es un error
          if (!/cancel/i.test(String(e && (e.message || e)))) toast("No se pudo guardar el archivo: " + (e.message || e), 6000);
        }
      };
    }
  }

  /* ---------- 2. Botón Atrás (Android) ---------- */
  function cerrarLoQueEsteAbierto() {
    const dlgs = $$("dialog[open]");
    if (dlgs.length) { dlgs[dlgs.length - 1].close(); return true; }
    const pop = $$(".pop-panel").find((p) => !p.classList.contains("oculto"));
    if (pop) {
      pop.classList.add("oculto");
      $$("[aria-haspopup='menu']").forEach((b) => b.setAttribute("aria-expanded", "false"));
      return true;
    }
    const burbuja = $("#ayuda");
    if (burbuja && !burbuja.classList.contains("oculto")) { burbuja.classList.add("oculto"); return true; }
    const pantalla = $("#pantalla");
    if (pantalla && !pantalla.hidden) { const b = $("#pantalla-salir"); if (b) b.click(); return true; }
    return false;
  }
  if (NATIVA) {
    const APP = plugin("App");
    if (APP && APP.addListener) {
      APP.addListener("backButton", () => {
        if (cerrarLoQueEsteAbierto()) return;
        if (window.scrollY > 300) { window.scrollTo({ top: 0, behavior: "smooth" }); return; }
        if (APP.minimizeApp) APP.minimizeApp(); else if (APP.exitApp) APP.exitApp();
      });
      // 3. Al volver a la app: datos al día y revisar si hay versión nueva
      APP.addListener("resume", () => {
        if (S.app && S.app.tic) S.app.tic();
        if (S.extras && S.extras.revisarActualizacion) S.extras.revisarActualizacion();
      });
    }
  }

  /* ---------- 4. Deslizar hacia abajo para actualizar ---------- */
  function iniciarDeslizar() {
    if (!("ontouchstart" in window)) return;
    const ind = U.h("div", { class: "ptr", "aria-hidden": "true" }, U.h("span", { class: "ptr-ico" }), U.h("span", { class: "ptr-txt" }, "Deslice para actualizar"));
    document.body.append(ind);
    const UMBRAL = 80;
    let y0 = null, dy = 0, activo = false;
    const bloqueado = () => !!$("dialog[open]") || $$(".pop-panel").some((p) => !p.classList.contains("oculto"));
    const ocultar = () => { y0 = null; dy = 0; activo = false; ind.style.transform = ""; ind.classList.remove("ver", "listo", "cargando"); };
    window.addEventListener("touchstart", (e) => {
      if (window.scrollY > 0 || e.touches.length !== 1 || bloqueado() || (e.target && e.target.closest && e.target.closest("dialog, .pop-panel, button, a, input, select, textarea, canvas"))) { ocultar(); return; }
      y0 = e.touches[0].clientY; dy = 0; activo = false;
    }, { passive: true });
    window.addEventListener("touchmove", (e) => {
      if (y0 == null) return;
      if (bloqueado()) { ocultar(); return; }
      dy = e.touches[0].clientY - y0;
      if (dy <= 14 || window.scrollY > 0) { if (activo) ocultar(); return; }
      activo = true;
      const d = Math.min(dy, UMBRAL * 1.5);
      ind.classList.add("ver");
      ind.style.transform = `translate(-50%, ${Math.round(d * 0.6)}px)`;
      ind.classList.toggle("listo", dy >= UMBRAL);
      ind.querySelector(".ptr-txt").textContent = dy >= UMBRAL ? "Suelte para actualizar" : "Deslice para actualizar";
    }, { passive: true });
    window.addEventListener("touchcancel", ocultar, { passive: true });
    window.addEventListener("touchend", async () => {
      if (y0 == null || !activo) { y0 = null; return; }
      const listo = dy >= UMBRAL;
      y0 = null; activo = false;
      if (!listo) { ind.style.transform = ""; ind.classList.remove("ver", "listo"); return; }
      ind.classList.add("cargando");
      ind.querySelector(".ptr-txt").textContent = navigator.onLine ? "Actualizando…" : "Sin internet";
      try {
        if (navigator.onLine && S.app) {
          if (S.app.tic) await S.app.tic();
          if (S.app.cargar) await S.app.cargar({ silencioso: true });
        }
      } catch (e) { /* el aviso de la página ya lo explica */ }
      setTimeout(() => { ind.style.transform = ""; ind.classList.remove("ver", "listo", "cargando"); }, 400);
    });
  }

  /* ---------- 5. Tema de la pantalla (Ajustes) ---------- */
  function iniciarTema() {
    const radios = $$("input[name='cfg-tema']");
    if (!radios.length) return;
    const actual = () => { const t = U.leer("sdrt2_tema", null); return t === "claro" || t === "oscuro" ? t : "auto"; };
    const marcar = () => radios.forEach((r) => { r.checked = r.value === actual(); });
    marcar();
    radios.forEach((r) => r.addEventListener("change", () => { if (r.checked && S.app && S.app.ponerTema) S.app.ponerTema(r.value); }));
    // El botón de la luna (computadora) cambia el tema: mantener los radios al día
    const b = $("#btn-tema"); if (b) b.addEventListener("click", () => setTimeout(marcar, 0));
    // En automático, seguir los cambios del celular (por ejemplo, modo oscuro de noche)
    if (window.matchMedia) {
      const mq = matchMedia("(prefers-color-scheme: dark)");
      const cambio = () => { if (actual() === "auto" && S.app && S.app.ponerTema) S.app.ponerTema("auto"); };
      if (mq.addEventListener) mq.addEventListener("change", cambio); else if (mq.addListener) mq.addListener(cambio);
    }
  }

  function iniciar() { iniciarDeslizar(); iniciarTema(); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", iniciar); else iniciar();
})(window.SDRT);
