/* =========================================================================
   SDRT · Asistente interactivo "Conectar el nodo a internet"
   - Conexión directa por Bluetooth (Web Bluetooth BLE) al ESP32 cercano
     (SDRT-1 / SDRT-2) SIN desconectar el celular/PC de su red WiFi ni datos.
   - Muestra las redes WiFi 2.4 GHz que detecta el ESP32 o permite escribir
     nombre de red y contraseña directamente.
   - Recuerda opcionalmente la última red configurada en el dispositivo para
     enviarla al otro ESP32 en 1 toque.
   - Soporta apertura directa desde QR: ?conectar=1 o ?conectar=2.
   ========================================================================= */
(function (S) {
  "use strict";
  const U = S.u, h = U.h;
  const $ = (q) => document.querySelector(q);
  const $$ = (q) => Array.from(document.querySelectorAll(q));

  // Coinciden con BleProvision.h del firmware ESP32
  const BLE_SVC    = "4fafc201-1fb5-459e-8fcc-c5c9c331914b";
  const BLE_CMD    = "beb5483e-36e1-4688-b7f5-ea07361b26a8";
  const BLE_STATUS = "beb5483e-36e1-4688-b7f5-ea07361b26a9";
  const BLE_NETS   = "beb5483e-36e1-4688-b7f5-ea07361b26aa";

  const HOTSPOT = { ssid: "SDRT-Internet", pass: "lagunasdrt" };
  const RED_NODO = { 1: "SDRT-1-Conductividad", 2: "SDRT-2-Multisensor" };
  const EN_LINEA_MS = 90e3;
  const CLAVE_MEM = "sdrt2_wifi_mem";

  let sis = 1, temporizador = null, abiertoEn = 0;
  let bleDev = null, bleCmd = null, bleStatus = null, bleNets = null;
  let ultRedes = [];

  const enc = new TextEncoder();
  const dec = new TextDecoder();

  function leerMem() {
    try { return JSON.parse(localStorage.getItem(CLAVE_MEM) || "{}"); } catch (_) { return {}; }
  }
  function guardarMem(ssid, pass) {
    if (!ssid) return;
    try {
      const m = leerMem();
      m.ultima = { ssid, pass: pass || "" };
      m.redes = m.redes || {};
      m.redes[ssid] = pass || "";
      localStorage.setItem(CLAVE_MEM, JSON.stringify(m));
    } catch (_) { /* nada */ }
  }

  function copiar(texto, boton) {
    const listo = () => { const t = boton.textContent; boton.textContent = "Copiado"; setTimeout(() => { boton.textContent = t; }, 1400); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(texto).then(listo, () => {});
    else {
      const a = h("textarea", { style: "position:fixed;opacity:0" }); a.value = texto; document.body.append(a); a.select();
      try { document.execCommand("copy"); listo(); } catch (_) { /* nada */ }
      a.remove();
    }
  }
  function dato(etq, valor) {
    const b = h("button", { type: "button", class: "btn chico cn-copiar", onclick: (e) => copiar(valor, e.currentTarget) }, "Copiar");
    return h("div", { class: "cn-dato" }, h("span", {}, etq), h("b", {}, valor), b);
  }

  function estado(e, txt) {
    const el = $("#cn-estado");
    if (!el) return;
    el.className = "cn-estado " + e;
    el.replaceChildren(h("span", { class: "punto " + (e === "ok" ? "ok" : e === "esp" ? "lento" : "") }), h("span", {}, txt));
  }

  function estadoBle(txt, ok = false) {
    const el = $("#cn-ble-msg");
    if (!el) return;
    el.textContent = txt;
    el.className = "nota cn-ble-msg" + (ok ? " ok" : "");
  }

  function pintarRedes(redes) {
    ultRedes = redes || [];
    const lista = $("#cn-redes-lista");
    if (!lista) return;
    if (!ultRedes.length) {
      lista.replaceChildren(h("p", { class: "nota" }, "No se encontraron redes 2.4 GHz. Puedes escribir el nombre de tu red abajo."));
      return;
    }
    const mem = leerMem().redes || {};
    lista.replaceChildren(...ultRedes.map((r) => {
      const barras = r.rssi > -60 ? "Excelente" : r.rssi > -72 ? "Buena" : "Débil";
      const guardada = Object.prototype.hasOwnProperty.call(mem, r.ssid);
      return h("button", {
        type: "button",
        class: "cn-red-item" + (guardada ? " guardada" : ""),
        onclick: () => {
          $("#cn-ssid").value = r.ssid;
          if (guardada && mem[r.ssid]) {
            $("#cn-pass").value = mem[r.ssid];
            estadoBle(`Red "${r.ssid}" recordada en este dispositivo. Presiona Conectar.`, true);
          } else {
            $("#cn-pass").value = "";
            $("#cn-pass").focus();
          }
        },
      },
        h("span", { class: "cn-red-nom" }, r.ssid, guardada ? h("small", { class: "cn-tag" }, "Recordada") : null),
        h("span", { class: "cn-red-meta num" }, `${r.abierta ? "Abierta · " : ""}${barras} (${r.rssi} dBm)`));
    }));
  }

  function parsearRedes(texto) {
    return texto.split("\n").map((l) => l.trim()).filter(Boolean).map((l) => {
      const [ssid, rssi, abierta] = l.split("\t");
      return { ssid: ssid || "", rssi: Number(rssi) || -90, abierta: abierta === "1" };
    }).filter((r) => r.ssid);
  }

  function aplicarEstadoBle(texto) {
    try {
      const d = JSON.parse(texto);
      if (d.s === 1 || d.s === 2) {
        sis = d.s;
        $$("#cn-sis button").forEach((b) => b.setAttribute("aria-selected", String(+b.dataset.sis === sis)));
      }
      if (d.c) {
        estadoBle(`Conectado a "${d.ssid}" (IP ${d.ip}, ${d.rssi} dBm). Ya está enviando datos a ThingSpeak.`, true);
        const btnOtro = $("#cn-enviar-otro");
        if (btnOtro) {
          const otro = sis === 1 ? 2 : 1;
          btnOtro.textContent = `Enviar esta misma red al Sistema ${otro}`;
          btnOtro.hidden = false;
        }
        revisar();
      } else if (d.st === "conectando") {
        estadoBle(`Conectando el nodo a "${d.ssid}"… espera unos segundos.`);
      } else if (d.st === "escaneando") {
        estadoBle("Buscando redes WiFi 2.4 GHz cercanas…");
      } else if (d.st === "error") {
        estadoBle("No se pudo conectar o escanear. Verifica el nombre y contraseña de la red 2.4 GHz.");
      } else {
        estadoBle(`Enlazado con SDRT-${sis}. Elige una red de la lista o escribe su nombre y contraseña.`);
      }
    } catch (_) { /* ignorar JSON parcial */ }
  }

  async function enviarCmdBle(txt) {
    if (!bleCmd) throw new Error("Primero enlaza el nodo por Bluetooth.");
    await bleCmd.writeValue(enc.encode(txt));
  }

  function desconectarBle() {
    try { if (bleDev && bleDev.gatt && bleDev.gatt.connected) bleDev.gatt.disconnect(); } catch (_) { /* nada */ }
    bleDev = bleCmd = bleStatus = bleNets = null;
    const panel = $("#cn-ble-panel");
    if (panel) panel.hidden = true;
    const btn = $("#cn-ble-buscar");
    if (btn) btn.textContent = `Buscar nodo SDRT-${sis} por Bluetooth`;
  }

  async function conectarBle(objetivoSis = sis) {
    if (!navigator.bluetooth) {
      const nativa = !!(window.Capacitor && (window.Capacitor.isNativePlatform ? window.Capacitor.isNativePlatform() : window.Capacitor.platform !== "web"));
      if (nativa) {
        const urlChrome = `https://quevedojf.github.io/sdrt-laguna-app/?conectar=${objetivoSis}`;
        estadoBle("Abriendo enlace Bluetooth en Chrome (sin cambiar tu WiFi)…");
        window.open(urlChrome, "_blank", "noopener");
        return;
      }
      estadoBle("Este navegador no soporta Bluetooth Web. Usa Chrome en Android/PC o abre el respaldo manual abajo.");
      const det = $("#cn-manual-det");
      if (det) det.open = true;
      return;
    }
    const btn = $("#cn-ble-buscar");
    try {
      desconectarBle();
      if (btn) { btn.disabled = true; btn.textContent = "Buscando nodo cercano…"; }
      estadoBle(`Selecciona SDRT-${objetivoSis} en la ventana de Bluetooth…`);
      bleDev = await navigator.bluetooth.requestDevice({
        filters: [{ namePrefix: "SDRT-" }, { services: [BLE_SVC] }],
        optionalServices: [BLE_SVC],
      });
      bleDev.addEventListener("gattserverdisconnected", () => {
        bleCmd = bleStatus = bleNets = null;
        if (btn) btn.textContent = `Buscar nodo SDRT-${sis} por Bluetooth`;
      });
      const srv = await bleDev.gatt.connect();
      const svc = await srv.getPrimaryService(BLE_SVC);
      bleCmd = await svc.getCharacteristic(BLE_CMD);
      bleStatus = await svc.getCharacteristic(BLE_STATUS);
      bleNets = await svc.getCharacteristic(BLE_NETS);

      await bleStatus.startNotifications();
      bleStatus.addEventListener("characteristicvaluechanged", (e) => aplicarEstadoBle(dec.decode(e.target.value)));
      await bleNets.startNotifications();
      bleNets.addEventListener("characteristicvaluechanged", (e) => pintarRedes(parsearRedes(dec.decode(e.target.value))));

      const stIni = await bleStatus.readValue();
      aplicarEstadoBle(dec.decode(stIni));

      const panel = $("#cn-ble-panel");
      if (panel) panel.hidden = false;
      if (btn) btn.textContent = `Cambiar nodo (${bleDev.name || "SDRT"})`;

      // Prellenar si el usuario ya tiene una red recordada en este dispositivo
      const ult = leerMem().ultima;
      if (ult && ult.ssid && !$("#cn-ssid").value) {
        $("#cn-ssid").value = ult.ssid;
        $("#cn-pass").value = ult.pass || "";
      }

      // Escanear redes WiFi cercanas automáticamente
      await enviarCmdBle("SCAN");
    } catch (e) {
      if (e && e.name === "NotFoundError") {
        estadoBle("Búsqueda cancelada. Asegúrate de tener el ESP32 encendido cerca y el Bluetooth activado.");
      } else {
        estadoBle(`No se pudo enlazar por Bluetooth: ${(e && e.message) || e}. Si el nodo tiene firmware antiguo, actualízalo primero o usa el respaldo manual abajo.`);
      }
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  async function enviarWifi() {
    const ssid = ($("#cn-ssid").value || "").trim();
    const pass = $("#cn-pass").value || "";
    if (!ssid) { estadoBle("Escribe o elige el nombre de la red WiFi."); $("#cn-ssid").focus(); return; }
    if (pass.length > 0 && pass.length < 8) { estadoBle("La contraseña WiFi debe tener al menos 8 caracteres (o déjala vacía si es red abierta)."); return; }
    const btn = $("#cn-ble-conectar");
    try {
      if (btn) { btn.disabled = true; btn.textContent = "Enviando al nodo…"; }
      if ($("#cn-recordar") && $("#cn-recordar").checked) guardarMem(ssid, pass);
      await enviarCmdBle(`WIFI\t${ssid}\t${pass}`);
      estadoBle(`Red "${ssid}" enviada al ESP32. Conectando…`);
    } catch (e) {
      estadoBle(`Error al enviar credenciales: ${(e && e.message) || e}`);
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = "Conectar nodo"; }
    }
  }

  function pintar() {
    const nombre = (S.config().canales[sis] || {}).nombre || `Sistema ${sis}`;
    const elNom = $("#cn-sis-nombre"); if (elNom) elNom.textContent = nombre;
    const elRed = $("#cn-red-nodo"); if (elRed) elRed.textContent = RED_NODO[sis];
    $$("#cn-sis button").forEach((b) => b.setAttribute("aria-selected", String(+b.dataset.sis === sis)));
    const datos = $("#cn-hotspot");
    if (datos) datos.replaceChildren(dato("Nombre de la red", HOTSPOT.ssid), dato("Contraseña", HOTSPOT.pass));
    const btn = $("#cn-ble-buscar");
    if (btn && !bleCmd) btn.textContent = `Buscar nodo SDRT-${sis} por Bluetooth`;
    const btnOtro = $("#cn-enviar-otro");
    const ult = leerMem().ultima;
    if (btnOtro) {
      const otro = sis === 1 ? 2 : 1;
      btnOtro.hidden = !(ult && ult.ssid);
      btnOtro.textContent = `Enviar "${ult ? ult.ssid : ""}" al Sistema ${otro}`;
    }
  }

  async function revisar() {
    let p;
    try { p = await S.ts.pulso(sis); } catch (_) {
      estado("esp", "Sin conexión a internet en este dispositivo para verificar ThingSpeak (puedes usar datos móviles o cualquier WiFi).");
      return;
    }
    const u = p && p.filas && p.filas[p.filas.length - 1];
    const edad = u ? Date.now() - u.t : Infinity;
    if (edad <= EN_LINEA_MS) {
      estado("ok", `¡Listo! El nodo está en línea: última lectura hace ${U.duracion(edad)}.`);
    } else {
      const seg = Math.round((Date.now() - abiertoEn) / 1000);
      estado("esp", u
        ? `Esperando lecturas nuevas del nodo… (última hace ${U.duracion(edad)}; revisando cada 10 s, ${seg} s)`
        : `Esperando la primera lectura del nodo… (revisando cada 10 s, ${seg} s)`);
    }
  }

  S.conectar = {
    abrir(s) {
      const E = S.app && S.app.estado;
      sis = s || (E && E.vista !== "comp" ? Number(E.vista) : 1) || 1;
      abiertoEn = Date.now();
      pintar();
      estado("esp", "Revisando estado en ThingSpeak…");
      const ult = leerMem().ultima;
      if (ult && ult.ssid) {
        if ($("#cn-ssid")) $("#cn-ssid").value = ult.ssid;
        if ($("#cn-pass")) $("#cn-pass").value = ult.pass || "";
      }
      $("#dlg-conectar").showModal();
      revisar();
      clearInterval(temporizador);
      temporizador = setInterval(revisar, 10000);
    },
  };

  function iniciar() {
    const d = $("#dlg-conectar");
    if (!d) return;
    d.addEventListener("close", () => { clearInterval(temporizador); desconectarBle(); });
    $$("#cn-sis button").forEach((b) => b.addEventListener("click", () => { sis = +b.dataset.sis; pintar(); revisar(); }));
    $$("[data-conectar]").forEach((b) => b.addEventListener("click", () => {
      $$(".pop-panel").forEach((x) => x.classList.add("oculto"));
      const hb = $("#btn-herr"); if (hb) hb.setAttribute("aria-expanded", "false");
      S.conectar.abrir();
    }));

    const btnBuscar = $("#cn-ble-buscar");
    if (btnBuscar) btnBuscar.addEventListener("click", () => conectarBle(sis));
    const btnRescan = $("#cn-ble-rescan");
    if (btnRescan) btnRescan.addEventListener("click", () => enviarCmdBle("SCAN").catch((e) => estadoBle(e.message)));
    const btnConectar = $("#cn-ble-conectar");
    if (btnConectar) btnConectar.addEventListener("click", enviarWifi);
    const btnVerPass = $("#cn-ver-pass");
    if (btnVerPass) {
      btnVerPass.addEventListener("click", () => {
        const inp = $("#cn-pass");
        if (!inp) return;
        const ver = inp.type === "password";
        inp.type = ver ? "text" : "password";
        btnVerPass.textContent = ver ? "Ocultar" : "Ver";
      });
    }
    const btnOtro = $("#cn-enviar-otro");
    if (btnOtro) {
      btnOtro.addEventListener("click", async () => {
        const otro = sis === 1 ? 2 : 1;
        sis = otro;
        pintar();
        await conectarBle(otro);
        const ult = leerMem().ultima;
        if (bleCmd && ult && ult.ssid) {
          $("#cn-ssid").value = ult.ssid;
          $("#cn-pass").value = ult.pass || "";
          await enviarWifi();
        }
      });
    }

    // Apertura automática al escanear el QR de la etiqueta (?conectar=1 o ?conectar=2)
    try {
      const q = new URLSearchParams(location.search).get("conectar");
      if (q === "1" || q === "2") {
        setTimeout(() => S.conectar.abrir(Number(q)), 350);
      }
    } catch (_) { /* nada */ }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", iniciar); else iniciar();
})(window.SDRT);
