/* =========================================================================
   SDRT · Revisor de alertas en segundo plano (app Android)
   Lo ejecuta Android cada ~15 min aunque la app esté cerrada (Background Runner).
   Consulta la última lectura de cada canal en ThingSpeak y manda una
   notificación cuando un sistema pasa a Alerta o Crítico, vuelve a Normal,
   deja de enviar datos o se reconecta.
   No hay DOM ni localStorage: el estado se guarda en CapacitorKV.
   ========================================================================= */

var API_BASE = "https://sdrt-asistente-laguna.onrender.com";
// Canal único del Sistema Multisensor (sin claves en el frontend: las claves viven en servidor-ia).
var CANALES_BASE = {
  2: { nombre: "Sistema Multisensor", id: "3594101", clave: "" },
};
var ESTADOS = { 0: "Normal", 1: "Alerta", 2: "Crítico" };
var LECTURA_FRESCA_MS = 10 * 60e3;      // solo alertar cambios de estado si la lectura es reciente (<= 10 min)
var SIN_DATOS_MS = 10 * 60e3;           // "sin datos" si la última lectura tiene más de 10 min
var MAX_EDAD_SIN_DATOS_MS = 45 * 60e3;  // si ya lleva > 45 min apagado (p. ej. tras horas en reposo), no enviar aviso tardío
var RECONECTA_MS = 5 * 60e3;            // "volvió a enviar" solo con lectura reciente (<= 5 min, menor que SIN_DATOS_MS)
var APP_ABIERTA_MS = 3 * 60e3;          // con la app abierta avisa la propia página: aquí no se repite

function leer(k, def) {
  try {
    var r = CapacitorKV.get(k);
    return r && r.value ? JSON.parse(r.value) : def;
  } catch (e) { return def; }
}
function guardar(k, v) { CapacitorKV.set(k, JSON.stringify(v)); }
function num(v) { var n = parseFloat(v); return isFinite(n) ? n : null; }
function fmt(v, d) { return v == null ? "" : v.toFixed(d); }
function hace(ms) {
  var m = Math.round(ms / 60e3);
  if (m < 60) return m + " min";
  var h = Math.floor(m / 60);
  return h < 48 ? h + " h " + (m % 60) + " min" : Math.round(h / 24) + " días";
}

// La app (con la página abierta) manda sus canales, si los avisos están activos y que sigue abierta.
addEventListener("configurar", function (resolve, reject, args) {
  try {
    if (args && args.canales) guardar("canales", args.canales);
    if (args && typeof args.activo === "boolean") guardar("activo", args.activo);
    guardar("vistoApp", Date.now());
    resolve();
  } catch (e) { reject(e); }
});

addEventListener("revisar", async function (resolve, reject) {
  try {
    if (!leer("activo", true)) { resolve(); return; }
    var canales = leer("canales", CANALES_BASE);
    var memoria = leer("memoria", {});
    var appAbierta = Date.now() - leer("vistoApp", 0) < APP_ABIERTA_MS;
    var avisos = [];

    var s = 2;
    {
      var c = canales[s] || CANALES_BASE[s];
      var id = String((c && c.id) || "").trim();
      var clave = String((c && c.clave) || "").trim();
      var usarProxy = !clave && (!id || id === CANALES_BASE[s].id);
      if (usarProxy || id) {
      var urlDirecta = id
        ? "https://api.thingspeak.com/channels/" + encodeURIComponent(id) +
          "/feeds/last.json?status=true" + (clave ? "&api_key=" + encodeURIComponent(clave) : "")
        : "";
      var urlProxy = API_BASE + "/api/thingspeak/" + s + "/last?status=true";
      var u = null;
      try {
        var r = urlDirecta ? await fetch(urlDirecta) : null;
        if (r && r.ok) {
          var txt = await r.text();
          if (txt && txt.trim() !== "-1") u = JSON.parse(txt);
        }
        if ((!u || !u.created_at) && usarProxy) {
          var rp = await fetch(urlProxy);
          if (rp && rp.ok) u = await rp.json();
        }
      } catch (e) { u = null; } // sin internet en el celular: se intenta en la siguiente revisión
      if (u && u.created_at) {

      var t = Date.parse(u.created_at);
      var edad = Date.now() - t;
      // Mapeo de campos del código del maestro (Codigo_General_Maestro.ino):
      // field1 = Turbidez (NTU), field2 = Batería (%), field3 = CE (µS/cm), field4 = pH, field5 = Voltaje batería (V)
      var turb = num(u.field1), bat = num(u.field2), ce = num(u.field3), ph = num(u.field4), vbat = num(u.field5);
      var batConectada = bat != null && (vbat == null || vbat >= 4.5);
      var est = num(u.field6) == null ? null : Math.round(num(u.field6));
      var causas = [];
      if (est == null && (turb != null || batConectada || ph != null)) {
        est = 0;
        if (turb != null && turb >= 100) { est = 2; causas.push("Turbidez crítica"); }
        else if (turb != null && turb >= 75) { est = Math.max(est, 1); causas.push("Turbidez alerta"); }
        if (batConectada && bat <= 10) { est = 2; causas.push("Batería crítica (" + fmt(bat, 0) + " %)"); }
        else if (batConectada && bat <= 20) { est = Math.max(est, 1); causas.push("Batería baja (" + fmt(bat, 0) + " %)"); }
        if (ph != null && (ph < 6.0 || ph > 9.0)) { est = 2; causas.push("pH crítico"); }
        else if (ph != null && (ph < 6.5 || ph > 8.5)) { est = Math.max(est, 1); causas.push("pH alerta"); }
      }
      var nombre = c.nombre || "Sistema Multisensor";
      var m = memoria[s];

      if (m) {
        // Solo avisar de Alerta/Crítico/Normal si el sensor está encendido (lectura fresca) y es nueva.
        if (edad <= LECTURA_FRESCA_MS && est != null && m.est != null && est !== m.est && t !== m.t) {
          if (est >= 1) {
            var cuerpo = (turb != null ? "Turbidez " + fmt(turb, 1) + " NTU. " : "") +
              (bat != null ? "Batería " + fmt(bat, 0) + " %" + (vbat != null ? " (" + fmt(vbat, 2) + " V)" : "") + ". " : "") +
              (ce != null ? "CE " + fmt(ce, 0) + " µS/cm. " : "") +
              (ph != null ? "pH " + fmt(ph, 2) + ". " : "") +
              (u.status ? "Causa: " + u.status : (causas.length ? "Causa: " + causas.join(", ") : ""));
            avisos.push({ id: s * 10 + 1, title: nombre + ": " + (ESTADOS[est] || "Alerta"), body: cuerpo || "Revise las mediciones en la app." });
          } else if (m.est >= 1) {
            avisos.push({ id: s * 10 + 1, title: nombre + ": volvió a Normal", body: "Las mediciones regresaron al rango normal." });
          }
        }
        // Solo avisar "sin datos" si se desconectó hace poco (10–45 min), nunca horas después de apagarlo.
        if (edad > SIN_DATOS_MS && edad <= MAX_EDAD_SIN_DATOS_MS && !m.caido) {
          avisos.push({ id: s * 10 + 2, title: nombre + ": sin datos", body: "No llegan lecturas desde hace " + hace(edad) + ". Revise la alimentación y el internet del nodo." });
        }
        if (edad <= RECONECTA_MS && m.caido && t !== m.t) {
          avisos.push({ id: s * 10 + 2, title: nombre + ": volvió a enviar datos", body: "El nodo se reconectó." });
        }
      }
      memoria[s] = {
        est: est != null ? est : m ? m.est : null,
        t: t,
        caido: edad > SIN_DATOS_MS ? true : edad <= RECONECTA_MS ? false : !!(m && m.caido),
      };
      }
      }
    }

    guardar("memoria", memoria);
    if (avisos.length && !appAbierta) {
      var ahora = new Date(Date.now() + 1000);
      await CapacitorNotifications.schedule(avisos.map(function (a) {
        return { id: a.id, title: a.title, body: a.body, scheduleAt: ahora, autoCancel: true };
      }));
    }
    resolve();
  } catch (e) {
    console.error("SDRT alertas: " + e);
    reject(e);
  }
});
