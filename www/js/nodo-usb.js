/* =========================================================================
   SDRT · Internet del nodo por cable USB (Web Serial, Chrome / Edge)
   Desde Ajustes se elige la red WiFi del ESP32 sin entrar a otra página:
   la página habla con el firmware por el puerto serie (comandos @estado,
   @redes y @wifi, ver firmware/Nodo_SDRT/Portal.h).
   ========================================================================= */
(function (S) {
  "use strict";
  const U = S.u;
  const $ = (id) => document.getElementById(id);
  const FILTROS = [{ usbVendorId: 0x10c4 }, { usbVendorId: 0x1a86 }, { usbVendorId: 0x0403 }, { usbVendorId: 0x303a }];

  let puerto = null, lector = null, escritor = null, cerrando = false;
  let espera = null;            // { prefijo, resolver }
  let buffer = "";

  const msg = (t, tipo = "") => { const el = $("usb-msg"); el.textContent = t; el.className = "resultado " + tipo; };
  const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

  function alLinea(l) {
    if (!l.startsWith("@")) return;
    if (espera && l.startsWith(espera.prefijo)) { const e = espera; espera = null; e.resolver(l.slice(e.prefijo.length).trim()); }
    else if (espera && l.startsWith("@ERROR")) { const e = espera; espera = null; e.resolver({ error: l.slice(6).trim() }); }
  }
  async function leer() {
    const dec = new TextDecoderStream();
    puerto.readable.pipeTo(dec.writable).catch(() => {});
    lector = dec.readable.getReader();
    try {
      for (;;) {
        const { value, done } = await lector.read();
        if (done) break;
        buffer += value;
        let i;
        while ((i = buffer.indexOf("\n")) >= 0) { alLinea(buffer.slice(0, i).replace(/\r$/, "")); buffer = buffer.slice(i + 1); }
      }
    } catch (e) { /* puerto cerrado */ }
    if (!cerrando) { pintarDesconectado(); msg("Se desconectó el cable USB.", "mal"); }
  }
  async function enviar(t) { await escritor.write(new TextEncoder().encode(t + "\n")); }
  // Envía un comando y espera la respuesta con el prefijo indicado
  function pedir(cmd, prefijo, ms) {
    return new Promise(async (resolver) => {
      const t = setTimeout(() => { if (espera && espera.resolver === r) espera = null; resolver(null); }, ms);
      const r = (v) => { clearTimeout(t); resolver(v); };
      espera = { prefijo, resolver: r };
      try { await enviar(cmd); } catch (e) { clearTimeout(t); espera = null; resolver(null); }
    });
  }
  async function estado(intentos = 1) {
    for (let i = 0; i < intentos; i++) {
      const r = await pedir("@estado", "@ESTADO", 1500);
      if (r && typeof r === "string") { try { return JSON.parse(r); } catch (e) { /* línea cortada */ } }
    }
    return null;
  }

  let ultimoEstado = null;
  function pintarEstado(d) {
    ultimoEstado = d;
    $("usb-nodo").textContent = d.descripcion || d.nodo;
    $("usb-pend").textContent = d.pendientes ? `${d.pendientes} lecturas guardadas esperando internet (se suben solas al conectarse).` : "";
    pintarTelegram(d.telegram);
    pintarCal(d);
    pintarFirmware(d);
    const w = d.wifi || {};
    $("usb-wifi").textContent = w.conectado ? `Conectado a "${w.ssid}" (${w.rssi} dBm)` : w.ssid ? `Sin internet: intentando conectar a "${w.ssid}"` : "Sin red configurada";
    $("usb-wifi").className = w.conectado ? "resultado ok" : "resultado mal";
    pintarGuardadas(d.guardadas || [], d.maxRedes || 6);
  }
  // Registro de redes guardadas, con botón para borrar cada una (pide confirmación con un segundo clic)
  function pintarGuardadas(lista, max) {
    $("usb-cuenta").textContent = `${lista.length} de ${max}`;
    const ul = $("usb-lista");
    if (!lista.length) { ul.replaceChildren(U.h("li", { class: "vacio" }, "Ninguna red guardada todavía.")); return; }
    ul.replaceChildren(...lista.map((r) => {
      const info = r.actual ? U.h("span", { class: "red-info red-actual" }, "Conectada ahora")
        : U.h("span", { class: "red-info" }, r.ultima ? `Última conexión: ${U.fechaHora(r.ultima * 1000)}` : "Aún no se ha conectado");
      const b = U.h("button", { class: "btn chico", type: "button" }, "Borrar");
      b.addEventListener("click", async () => {
        if (b.dataset.confirmar !== "1") { b.dataset.confirmar = "1"; b.textContent = "¿Borrar? Clic otra vez"; setTimeout(() => { if (b.isConnected) { b.dataset.confirmar = ""; b.textContent = "Borrar"; } }, 4000); return; }
        b.disabled = true;
        const res = await pedir(`@olvidar	${r.ssid}`, "@OK", 4000);
        if (res === null || (res && res.error)) { msg(res && res.error ? res.error : "El nodo no respondió.", "mal"); b.disabled = false; return; }
        msg(`Se borró la red "${r.ssid}".`, "ok");
        const d = await estado(2); if (d) pintarEstado(d);
      });
      return U.h("li", {}, U.h("span", { class: "red-txt" }, U.h("span", { class: "red-nombre" }, r.ssid), info), b);
    }));
    const lleno = lista.length >= max;
    $("usb-guardar").disabled = lleno;
    if (lleno) msg(`Ya hay ${max} redes guardadas. Borre una para agregar otra.`, "mal");
  }
  function pintarDesconectado() {
    $("usb-panel").hidden = true;
    $("usb-conectar").hidden = false;
    puerto = null;
  }

  async function conectar() {
    if (!("serial" in navigator)) { msg("Este navegador no puede usar el USB. Abra la página en Google Chrome o Microsoft Edge en una computadora.", "mal"); return; }
    let p;
    try { p = await navigator.serial.requestPort({ filters: FILTROS }); }
    catch (e) { msg("No se eligió ningún dispositivo.", ""); return; }
    await abrir(p);
  }

  // Abre el puerto ya elegido y se comunica con el nodo
  async function abrir(p) {
    puerto = p;
    try {
      await puerto.open({ baudRate: 115200 });
      try { await puerto.setSignals({ dataTerminalReady: false, requestToSend: false }); } catch (e) { /* algunos adaptadores no lo permiten */ }
    } catch (e) { msg("No se pudo abrir el puerto. Cierre el Monitor Serie (Arduino / PlatformIO) e intente de nuevo.", "mal"); puerto = null; return; }
    cerrando = false; buffer = "";
    escritor = puerto.writable.getWriter();
    leer();
    msg("Conectando con el nodo… (puede tardar unos segundos si se reinicia)");
    const d = await estado(12);
    if (!d) { msg("El dispositivo no respondió. Verifique que sea un nodo SDRT con el firmware actualizado.", "mal"); await desconectar(); return; }
    $("usb-conectar").hidden = true;
    $("usb-panel").hidden = false;
    pintarEstado(d);
    msg("");
    buscarRedes();
  }

  async function buscarRedes() {
    const sel = $("usb-red");
    sel.replaceChildren(U.h("option", { value: "" }, "Buscando redes…"));
    const r = await pedir("@redes", "@REDES", 15000);
    let lista = [];
    try { lista = r && typeof r === "string" ? JSON.parse(r).redes : []; } catch (e) { lista = []; }
    lista.sort((a, b) => b.rssi - a.rssi);
    sel.replaceChildren(U.h("option", { value: "" }, lista.length ? `— Elegir red (${lista.length} encontradas) —` : "No se encontraron redes; escriba el nombre abajo"),
      ...lista.map((n) => U.h("option", { value: n.ssid }, `${n.ssid}  (${n.rssi >= -67 ? "buena" : n.rssi >= -80 ? "regular" : "débil"}${n.abierta ? ", abierta" : ""})`)));
  }

  async function guardar() {
    const ssid = ($("usb-otra").value.trim() || $("usb-red").value).trim();
    const pass = $("usb-pass").value;
    if (!ssid) { msg("Elija o escriba una red.", "mal"); return; }
    if (pass && (pass.length < 8 || pass.length > 63)) { msg("La contraseña debe tener de 8 a 63 caracteres.", "mal"); return; }
    if (/[\t\n]/.test(ssid + pass)) { msg("El nombre o la contraseña tienen caracteres no permitidos.", "mal"); return; }
    msg("Guardando en el nodo…");
    const r = await pedir(`@wifi\t${ssid}\t${pass}`, "@OK", 4000);
    if (r === null) { msg("El nodo no confirmó. Intente de nuevo.", "mal"); return; }
    if (r && r.error) { msg(r.error, "mal"); return; }
    $("usb-pass").value = "";
    msg(`Guardado. Conectando a "${ssid}"…`);
    { const d0 = await estado(2); if (d0) pintarEstado(d0); }
    for (let i = 0; i < 12; i++) {            // hasta ~36 s
      await dormir(3000);
      const d = await estado(1);
      if (!d) continue;
      pintarEstado(d);
      if (d.wifi && d.wifi.conectado) { msg(`Listo: el nodo tiene internet y enviará datos a ThingSpeak cada 16 s.`, "ok"); return; }
    }
    msg("El nodo aún no se conecta. Revise que la contraseña sea correcta y que la red sea de 2.4 GHz (el ESP32 no usa redes de 5 GHz).", "mal");
  }

  // Cierra la comunicación de la página pero deja el puerto elegido (para esptool)
  async function soltarPuerto() {
    cerrando = true;
    try { if (lector) await lector.cancel(); } catch (e) {}
    try { if (escritor) escritor.releaseLock(); } catch (e) {}
    await dormir(200);
    try { if (puerto) await puerto.close(); } catch (e) {}
    lector = escritor = null;
  }

  async function desconectar() {
    cerrando = true;
    try { if (lector) await lector.cancel(); } catch (e) {}
    try { if (escritor) { escritor.releaseLock(); } } catch (e) {}
    try { if (puerto) await puerto.close(); } catch (e) {}
    lector = escritor = null;
    pintarDesconectado();
  }

  /* ======================= Avisos por Telegram ======================= */
  const tgMsg = (t, tipo = "") => { const el = $("tg-msg"); el.textContent = t; el.className = "resultado " + tipo; };
  function pintarTelegram(t) {
    if (!t) return;
    if (t.activo && !$("tg-chat").value) $("tg-chat").value = t.chat || "";
    if (!$("tg-msg").textContent) tgMsg(t.activo ? `Avisos activos (chat ${t.chat}).` : "Avisos desactivados.", t.activo ? "ok" : "");
  }
  async function tgBuscarChat() {
    const tok = $("tg-token").value.trim();
    if (!/^\d+:[\w-]{20,}$/.test(tok)) { tgMsg("Pegue primero el token completo que le dio @BotFather.", "mal"); return; }
    tgMsg("Buscando…");
    try {
      const r = await fetch(`https://api.telegram.org/bot${tok}/getUpdates`, { cache: "no-store" });
      const j = await r.json();
      if (!j.ok) { tgMsg(r.status === 401 ? "El token no es correcto." : `Telegram respondió: ${j.description || r.status}`, "mal"); return; }
      const m = [...j.result].reverse().map((u) => u.message || u.channel_post || u.my_chat_member).find((x) => x && x.chat);
      if (!m) { tgMsg("No hay mensajes todavía. Envíele “hola” a su bot en Telegram y vuelva a presionar Buscar mi chat.", "mal"); return; }
      $("tg-chat").value = String(m.chat.id);
      tgMsg(`Chat encontrado: ${m.chat.first_name || m.chat.title || ""} (${m.chat.id}). Ahora presione Guardar en el nodo.`, "ok");
    } catch (e) { tgMsg("No se pudo consultar Telegram desde la página. Escriba el número de chat a mano (búsquelo con @userinfobot).", "mal"); }
  }
  async function tgGuardar(quitar = false) {
    const tok = quitar ? "" : $("tg-token").value.trim(), chat = quitar ? "" : $("tg-chat").value.trim();
    if (!quitar && (!/^\d+:[\w-]{20,}$/.test(tok) || !/^-?\d+$/.test(chat))) { tgMsg("Falta el token o el número de chat.", "mal"); return; }
    const r = await pedir(`@telegram\t${tok}\t${chat}`, "@OK", 4000);
    if (r === null || (r && r.error)) { tgMsg(r && r.error ? r.error : "El nodo no respondió.", "mal"); return; }
    $("tg-token").value = "";
    tgMsg(quitar ? "Avisos desactivados." : "Guardado en el nodo. Presione Enviar prueba para comprobar.", "ok");
    const d = await estado(2); if (d) pintarEstado(d);
  }
  async function tgPrueba() {
    tgMsg("Enviando…");
    const r = await pedir("@tgprueba", "@OK", 15000);
    if (r === null) { tgMsg("El nodo no respondió.", "mal"); return; }
    if (r && r.error) { tgMsg(r.error, "mal"); return; }
    tgMsg("Listo: revise su Telegram, debió llegar el mensaje de prueba.", "ok");
  }

  /* ======================= Calibración con patrones ======================= */
  const calMsg = (t, tipo = "") => { const el = $("cal-msg"); el.textContent = t; el.className = "resultado " + tipo; };
  const CAL_INFO = {
    ce: { nombre: "Conductividad (µS/cm)", unidad: "µS/cm", dec: 1, sugeridos: [1413, 12880], min: 1, nota: "Con 1 patrón se ajusta la pendiente; con 2 o más, la recta completa." },
    ph: { nombre: "pH", unidad: "", dec: 2, sugeridos: [7, 4, 10], min: 2, nota: "Use al menos 2 soluciones amortiguadoras (pH 7 y pH 4 o 10)." },
  };
  let calPuntos = [], calNueva = null;
  function pintarCal(d) {
    const sel = $("cal-var"), previo = sel.value;
    const vars = ["ce", "ph"].filter((k) => d.sensores && d.sensores[k]);
    sel.replaceChildren(...vars.map((k) => U.h("option", { value: k }, CAL_INFO[k].nombre)));
    if (vars.includes(previo)) sel.value = previo;
    if (!vars.length) { $("cal-vigente").textContent = "Este nodo no tiene sensores calibrables."; return; }
    const c = d.cal && d.cal[sel.value];
    if (c) $("cal-vigente").textContent = `valor = ${U.fmt(c.m, 4)} × V ${c.b < 0 ? "−" : "+"} ${U.fmt(Math.abs(c.b), 4)} · ${c.fecha ? "calibrada el " + U.fechaHora(c.fecha * 1000) : "de fábrica (Config.h)"}`;
    if (!calPuntos.length) calReiniciar();
  }
  function calReiniciar() {
    const k = $("cal-var").value || "ce";
    calPuntos = CAL_INFO[k].sugeridos.slice(0, CAL_INFO[k].min === 1 ? 1 : 2).map((v) => ({ valor: v, v: null }));
    calPintarPuntos();
  }
  function calPintarPuntos() {
    const k = $("cal-var").value || "ce", inf = CAL_INFO[k];
    $("cal-puntos").replaceChildren(...calPuntos.map((p, i) => {
      const inp = U.h("input", { type: "number", step: "any", value: p.valor, class: "num", "aria-label": `Valor del patrón ${i + 1}` });
      inp.addEventListener("input", () => { p.valor = parseFloat(inp.value); calCalcular(); });
      const bMed = U.h("button", { class: "btn chico", type: "button" }, p.v == null ? "Medir" : "Medir otra vez");
      bMed.addEventListener("click", async () => {
        bMed.disabled = true; calMsg(`Midiendo el patrón ${i + 1}…`);
        const r = await pedir(`@calmedir\t${k}`, "@CAL", 6000);
        bMed.disabled = false;
        if (r === null || (r && r.error)) { calMsg(r && r.error ? r.error : "El nodo no respondió.", "mal"); return; }
        const j = JSON.parse(r);
        if (j.v < 0.01) calMsg("El voltaje es 0: la sonda está fuera del líquido o desconectada.", "mal"); else calMsg("");
        p.v = j.v; calPintarPuntos();
      });
      const bQuitar = U.h("button", { class: "btn-ico", type: "button", "aria-label": "Quitar patrón", title: "Quitar patrón", html: U.ic("cerrar") });
      bQuitar.addEventListener("click", () => { calPuntos.splice(i, 1); calPintarPuntos(); });
      return U.h("tr", {}, U.h("td", {}, `Patrón ${i + 1}`), U.h("td", {}, inp, inf.unidad ? ` ${inf.unidad}` : ""),
        U.h("td", { class: "num" }, p.v == null ? "—" : `${U.fmt(p.v, 4)} V`), U.h("td", {}, bMed, calPuntos.length > 1 ? bQuitar : null));
    }));
    calCalcular();
  }
  function calCalcular() {
    const k = $("cal-var").value || "ce", inf = CAL_INFO[k], d = ultimoEstado;
    const pts = calPuntos.filter((p) => p.v != null && isFinite(p.valor));
    calNueva = null; $("cal-guardar").disabled = true;
    if (pts.length < inf.min) { $("cal-res").textContent = `${inf.nota} Mida ${inf.min > 1 ? `al menos ${inf.min} patrones` : "el patrón"} para calcular.`; return; }
    let m, b;
    if (pts.length === 1) {   // un punto (CE): se conserva la ordenada de fábrica y se ajusta la pendiente
      b = d && d.cal ? d.cal[k].fb : 0;
      m = (pts[0].valor - b) / pts[0].v;
    } else {
      const n = pts.length, sx = pts.reduce((a, p) => a + p.v, 0), sy = pts.reduce((a, p) => a + p.valor, 0);
      const sxx = pts.reduce((a, p) => a + p.v * p.v, 0), sxy = pts.reduce((a, p) => a + p.v * p.valor, 0);
      const den = n * sxx - sx * sx;
      if (Math.abs(den) < 1e-9) { $("cal-res").textContent = "Los voltajes medidos son iguales: revise que cada patrón sea distinto."; return; }
      m = (n * sxy - sx * sy) / den; b = (sy - m * sx) / n;
    }
    if (!isFinite(m) || !isFinite(b) || (k === "ce" && m <= 0)) { $("cal-res").textContent = "La calibración no es válida. Repita las mediciones."; return; }
    const errores = pts.map((p) => m * p.v + b - p.valor);
    let r2 = "";
    if (pts.length > 2) {
      const media = pts.reduce((a, p) => a + p.valor, 0) / pts.length;
      const sst = pts.reduce((a, p) => a + (p.valor - media) ** 2, 0), sse = errores.reduce((a, e) => a + e * e, 0);
      r2 = ` · R² = ${U.fmt(1 - sse / sst, 4)}`;
    }
    $("cal-res").textContent = `Nueva calibración: valor = ${U.fmt(m, 4)} × V ${b < 0 ? "−" : "+"} ${U.fmt(Math.abs(b), 4)}${r2} · diferencia máxima con los patrones: ${U.fmt(Math.max(...errores.map(Math.abs)), inf.dec)} ${inf.unidad}`;
    calNueva = { k, m, b, r2: pts.length > 2 ? Number(r2.replace(/[^\d.]/g, "")) || null : null, puntos: pts.map((p) => ({ valor: p.valor, v: p.v })) };
    $("cal-guardar").disabled = false;
  }
  async function calGuardar() {
    if (!calNueva) return;
    const r = await pedir(`@calfijar\t${calNueva.k}\t${calNueva.m.toFixed(6)}\t${calNueva.b.toFixed(6)}\t${Math.round(Date.now() / 1000)}`, "@OK", 4000);
    if (r === null || (r && r.error)) { calMsg(r && r.error ? r.error : "El nodo no respondió.", "mal"); return; }
    calMsg("Calibración guardada en el nodo y registrada en el historial. Las siguientes lecturas ya la usan.", "ok");
    if (S.herramientas && ultimoEstado) S.herramientas.registrarCalibracion({ s: ultimoEstado.sistema, var: calNueva.k, m: calNueva.m, b: calNueva.b, r2: calNueva.r2, puntos: calNueva.puntos });
    calPuntos = []; const d = await estado(2); if (d) pintarEstado(d);
  }
  // Verificación: mide el patrón 1 con la calibración vigente y registra el error en el historial
  async function calVerificar() {
    const k = $("cal-var").value, p = calPuntos[0];
    if (!p || !isFinite(p.valor) || p.valor <= 0) { calMsg("Escriba el valor del patrón 1.", "mal"); return; }
    calMsg("Midiendo el patrón con la calibración actual…");
    const r = await pedir(`@calmedir	${k}`, "@CAL", 6000);
    if (r === null || (r && r.error)) { calMsg(r && r.error ? r.error : "El nodo no respondió.", "mal"); return; }
    const j = JSON.parse(r);
    if (j.v < 0.01) { calMsg("El voltaje es 0: la sonda está fuera del líquido o desconectada.", "mal"); return; }
    const err = k === "ce" ? (100 * (j.valor - p.valor)) / p.valor : j.valor - p.valor;
    const tol = k === "ce" ? 5 : 0.1;
    if (S.herramientas && ultimoEstado) S.herramientas.registrarVerificacion({ s: ultimoEstado.sistema, var: k, patron: p.valor, medido: j.valor });
    calMsg(`Patrón ${U.fmt(p.valor, k === "ce" ? 0 : 2)} · el nodo mide ${U.fmt(j.valor, k === "ce" ? 1 : 2)} · error ${err > 0 ? "+" : ""}${U.fmt(err, k === "ce" ? 2 : 3)} ${k === "ce" ? "%" : "pH"}. ${Math.abs(err) > tol ? "Fuera de tolerancia: conviene recalibrar." : "Dentro de tolerancia."} Registrado en el historial.`, Math.abs(err) > tol ? "mal" : "ok");
  }
  async function calFabrica() {
    const r = await pedir(`@calborrar\t${$("cal-var").value}`, "@OK", 4000);
    if (r === null || (r && r.error)) { calMsg(r && r.error ? r.error : "El nodo no respondió.", "mal"); return; }
    calMsg("Se regresó a la calibración de fábrica.", "ok");
    const d = await estado(2); if (d) pintarEstado(d);
  }

  /* ======================= Actualizar el programa (esptool-js) ======================= */
  const fwMsg = (t, tipo = "") => { const el = $("fw-msg"); el.textContent = t; el.className = "resultado " + tipo; };
  const ESPTOOL = "https://unpkg.com/esptool-js@0.5.4/bundle.js";
  function pintarFirmware(d) {
    const f = window.SDRT_FIRMWARE_INFO && window.SDRT_FIRMWARE_INFO[d.sistema];
    $("fw-info").textContent = f
      ? `En el nodo: programa compilado el ${d.version || "—"}. Incluido en esta página: Sistema ${d.sistema}, compilado el ${f.compilado}.`
      : "Esta página no trae un programa para este nodo (falta la carpeta firmware/).";
    $("fw-instalar").disabled = !f;
  }
  function cargarScript(src) {
    return new Promise((ok, mal) => { const sc = document.createElement("script"); sc.src = src; sc.onload = ok; sc.onerror = () => mal(new Error("No se pudo cargar " + src)); document.head.appendChild(sc); });
  }
  async function instalarFirmware() {
    const d = ultimoEstado;
    if (!d || !puerto) return;
    const sis = d.sistema;
    const b = $("fw-instalar");
    if (b.dataset.confirmar !== "1") { b.dataset.confirmar = "1"; b.textContent = `¿Instalar el programa del Sistema ${sis}? Clic otra vez`; setTimeout(() => { b.dataset.confirmar = ""; b.textContent = "Instalar actualización"; }, 5000); return; }
    b.dataset.confirmar = ""; b.textContent = "Instalar actualización"; b.disabled = true;
    const barra = $("fw-barra"), i = barra.querySelector("i");
    try {
      fwMsg("Cargando el programa…");
      if (!(window.SDRT_FIRMWARE && window.SDRT_FIRMWARE[sis])) await cargarScript(`firmware/sistema${sis}.js?v=${window.SDRT_FIRMWARE_INFO[sis].compilado.replace(/\D/g, "")}`);
      const fw = window.SDRT_FIRMWARE[sis];
      const { ESPLoader, Transport } = await import(ESPTOOL);
      // Se libera el puerto de la página y se le pasa a esptool
      const p = puerto;
      await soltarPuerto();
      const transport = new Transport(p, true);
      const term = { clean() {}, writeLine() {}, write() {} };
      const esp = new ESPLoader({ transport, baudrate: 460800, terminal: term });
      fwMsg("Conectando con el chip… (si no avanza, mantenga presionado el botón BOOT del ESP32 unos segundos)");
      await esp.main();
      barra.hidden = false; i.style.width = "0%";
      const bin = (b64) => atob(b64);
      const archivos = [{ data: bin(fw.bootApp0), address: 0xe000 }, { data: bin(fw.app), address: 0x10000 }];
      const total = archivos.reduce((a, f) => a + f.data.length, 0);
      let hechos = 0;
      fwMsg("Instalando… no desconecte el cable.");
      await esp.writeFlash({
        fileArray: archivos, flashSize: "keep", flashMode: "keep", flashFreq: "keep", eraseAll: false, compress: true,
        reportProgress: (idx, escrito, tam) => { const previo = archivos.slice(0, idx).reduce((a, f) => a + f.data.length, 0); hechos = previo + escrito / tam * archivos[idx].data.length; i.style.width = `${Math.round(hechos / total * 100)}%`; },
      });
      await esp.after("hard_reset");
      await transport.disconnect();
      i.style.width = "100%";
      fwMsg("Listo: el programa se instaló y el nodo se está reiniciando. Reconectando…", "ok");
      await dormir(4000);
      await abrir(p);
      fwMsg("Actualización terminada.", "ok");
    } catch (e) {
      fwMsg(`No se pudo actualizar: ${e.message || e}. Desconecte y vuelva a conectar el cable e intente de nuevo.`, "mal");
      pintarDesconectado();
    } finally { b.disabled = false; setTimeout(() => { barra.hidden = true; }, 3000); }
  }

  /* ======================= Actualizar el programa sin cable (WiFi / OTA) ======================= */
  const RED_NODO_OTA = { 1: "SDRT-1-Conductividad", 2: "SDRT-2-Multisensor" };
  const otaMsg = (t, tipo = "") => { const el = $("ota-msg"); if (!el) return; el.textContent = t; el.className = "resultado " + tipo; };
  function pintarOtaWifi() {
    const sel = $("ota-sis");
    if (!sel) return;
    const sis = Number(sel.value) === 2 ? 2 : 1;
    const red = RED_NODO_OTA[sis];
    if ($("ota-red-nombre")) $("ota-red-nombre").textContent = red;
    if ($("ota-red-paso")) $("ota-red-paso").textContent = red;
    const f = window.SDRT_FIRMWARE_INFO && window.SDRT_FIRMWARE_INFO[sis];
    const info = $("ota-info");
    if (info) {
      if (f) {
        const kb = Math.round((f.bytes || 0) / 1024);
        info.textContent = `Versión disponible para Sistema ${sis}: compilada el ${f.compilado} (${kb.toLocaleString("es-MX")} KB).`;
      } else {
        info.textContent = "Esta copia no incluye todavía el binario compilado (ejecute generar_firmware_web.py).";
      }
    }
    const bDesc = $("ota-descargar");
    if (bDesc) bDesc.disabled = !(f && f.archivo);
  }
  async function descargarBinOta() {
    const sel = $("ota-sis");
    const sis = sel && Number(sel.value) === 2 ? 2 : 1;
    const f = window.SDRT_FIRMWARE_INFO && window.SDRT_FIRMWARE_INFO[sis];
    if (!f || !f.archivo) { otaMsg("No hay archivo .bin disponible para este sistema.", "mal"); return; }
    const b = $("ota-descargar");
    if (b) b.disabled = true;
    otaMsg(`Preparando firmware del Sistema ${sis}…`);
    try {
      const v = (f.compilado || "").replace(/\D/g, "");
      const res = await fetch(`firmware/${f.archivo}?v=${v}`, { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      const nombre = `SDRT-Sistema${sis}.bin`;
      if (U && typeof U.guardarNativo === "function") {
        await U.guardarNativo(nombre, blob);
        otaMsg(`Archivo ${nombre} listo. Guárdelo en su celular, conéctese a ${RED_NODO_OTA[sis]} y súbalo en 192.168.4.1.`, "ok");
      } else {
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url; a.download = nombre;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
        otaMsg(`Descargado ${nombre}. Conéctese a ${RED_NODO_OTA[sis]}, abra 192.168.4.1 y súbalo en "Actualizar programa".`, "ok");
      }
    } catch (e) {
      otaMsg(`No se pudo descargar el archivo .bin: ${e.message || e}`, "mal");
    } finally {
      if (b) b.disabled = false;
    }
  }
  function iniciarOtaWifi() {
    const sel = $("ota-sis");
    if (!sel) return;
    sel.addEventListener("change", () => { otaMsg(""); pintarOtaWifi(); });
    const bDesc = $("ota-descargar");
    if (bDesc) bDesc.addEventListener("click", descargarBinOta);
    const dlg = $("dlg-config");
    if (dlg) {
      // Al abrir Ajustes, preseleccionar el sistema que el usuario está viendo
      const btnCfg = $("btn-config");
      if (btnCfg) btnCfg.addEventListener("click", () => {
        const v = S.app && S.app.estado && S.app.estado.vista;
        if (v === "1" || v === "2") sel.value = v;
        pintarOtaWifi();
      });
    }
    pintarOtaWifi();
  }

  function iniciar() {
    iniciarOtaWifi();
    if (!$("usb-conectar")) return;
    $("usb-conectar").addEventListener("click", conectar);
    $("usb-buscar").addEventListener("click", buscarRedes);
    $("usb-guardar").addEventListener("click", guardar);
    $("usb-desconectar").addEventListener("click", async () => { await desconectar(); msg("Nodo desconectado."); });
    $("usb-ver").addEventListener("change", (e) => { $("usb-pass").type = e.target.checked ? "text" : "password"; });
    // Enter en estos campos no debe enviar el formulario de Ajustes
    ["usb-otra", "usb-pass"].forEach((id) => $(id).addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); guardar(); } }));
    $("dlg-config").addEventListener("close", () => { if (puerto) desconectar(); });
    $("tg-buscar").addEventListener("click", tgBuscarChat);
    $("tg-guardar").addEventListener("click", () => tgGuardar(false));
    $("tg-quitar").addEventListener("click", () => tgGuardar(true));
    $("tg-prueba").addEventListener("click", tgPrueba);
    $("cal-var").addEventListener("change", () => { calPuntos = []; if (ultimoEstado) pintarCal(ultimoEstado); });
    $("cal-agregar").addEventListener("click", () => { const k = $("cal-var").value, sug = CAL_INFO[k].sugeridos; calPuntos.push({ valor: sug[calPuntos.length] ?? "", v: null }); calPintarPuntos(); });
    $("cal-guardar").addEventListener("click", calGuardar);
    $("cal-fabrica").addEventListener("click", calFabrica);
    $("cal-verificar").addEventListener("click", calVerificar);
    $("fw-instalar").addEventListener("click", instalarFirmware);
    ["tg-token", "tg-chat"].forEach((id) => $(id).addEventListener("keydown", (e) => { if (e.key === "Enter") e.preventDefault(); }));
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", iniciar); else iniciar();
})(window.SDRT);
