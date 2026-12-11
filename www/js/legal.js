/* =========================================================================
   SDRT · Configuración legal, responsable institucional y limpieza local
   Jurisdicción base: México (LFPDPPP 2025, LFPC, LFDA)
   Distribución: GitHub Pages + APK directo (uso académico/institucional)
   ========================================================================= */
window.SDRT = window.SDRT || {};
(function (S) {
  "use strict";

  S.LEGAL = {
    responsable: "Instituto Tecnológico de Villahermosa",
    proyecto: "Proyecto de Residencia Profesional · Nodo SDRT (Laguna de las Ilusiones)",
    jurisdiccion: "México (Villahermosa, Tabasco)",
    distribucion: "Web (GitHub Pages) y aplicación Android (APK directo)",
    correoPrivacidad: "[REVISAR: correo institucional o de contacto si se desea habilitar]",
    domicilio: "[REVISAR: domicilio institucional completo si se desea publicar]",
    ultimaActualizacion: "2026-12-10",
    avisoIA: "Asistente impulsado por IA (Google Gemini vía servidor Render). Puede cometer errores; verifique las fuentes citadas y no escriba datos personales.",
    deslindeTecnico: "Las lecturas, alertas, referencias normativas (NOM-127, NOM-001, FAO) y respuestas de la IA son informativas y académicas; no sustituyen dictámenes oficiales, análisis de laboratorio acreditado ni asesoría médica.",
  };

  /**
   * Elimina todos los datos almacenados localmente por la aplicación
   * (preferencias, canales personalizados, notas de campo, calibraciones,
   * historial de chat en sesión y caché de IndexedDB).
   */
  S.borrarDatosLocales = async function () {
    const eliminados = { localStorage: 0, sessionStorage: 0, indexedDB: false };
    try {
      const claves = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith("sdrt2_")) claves.push(k);
      }
      for (const k of claves) {
        localStorage.removeItem(k);
        eliminados.localStorage++;
      }
    } catch (_) { /* ignorar si storage está bloqueado */ }

    try {
      const clavesSes = [];
      for (let i = 0; i < sessionStorage.length; i++) {
        const k = sessionStorage.key(i);
        if (k && k.startsWith("sdrt2_")) clavesSes.push(k);
      }
      for (const k of clavesSes) {
        sessionStorage.removeItem(k);
        eliminados.sessionStorage++;
      }
    } catch (_) { /* ignorar */ }

    try {
      if (S.cache && typeof S.cache.limpiar === "function") {
        await S.cache.limpiar();
        eliminados.indexedDB = true;
      } else if (typeof indexedDB !== "undefined") {
        await new Promise((ok) => {
          const req = indexedDB.deleteDatabase("sdrt2_cache");
          req.onsuccess = req.onerror = req.onblocked = () => ok();
        });
        eliminados.indexedDB = true;
      }
    } catch (_) { /* ignorar */ }

    return eliminados;
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { LEGAL: S.LEGAL, borrarDatosLocales: S.borrarDatosLocales };
  }
})(window.SDRT);
