"use strict";
const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const RAIZ_WEB = path.join(__dirname, "..", "www");
const NATIVO = path.join(__dirname, "..", "nativo");

function lum(hex) {
  const h = hex.replace("#", "");
  const c = [0, 2, 4].map((i) => {
    const v = parseInt(h.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
function contraste(c1, c2) {
  const l1 = lum(c1), l2 = lum(c2);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function cargarEnSandbox(archivos, extras = {}) {
  const ctx = {
    window: {},
    localStorage: {
      _m: new Map(),
      get length() { return this._m.size; },
      key(i) { return [...this._m.keys()][i] ?? null; },
      getItem(k) { return this._m.has(k) ? this._m.get(k) : null; },
      setItem(k, v) { this._m.set(k, String(v)); },
      removeItem(k) { this._m.delete(k); },
    },
    sessionStorage: {
      _m: new Map(),
      get length() { return this._m.size; },
      key(i) { return [...this._m.keys()][i] ?? null; },
      getItem(k) { return this._m.has(k) ? this._m.get(k) : null; },
      setItem(k, v) { this._m.set(k, String(v)); },
      removeItem(k) { this._m.delete(k); },
    },
    Date,
    Math,
    ...extras,
  };
  ctx.window.SDRT = {};
  vm.createContext(ctx);
  for (const a of archivos) {
    const src = fs.readFileSync(path.join(RAIZ_WEB, a), "utf8");
    vm.runInContext(src, ctx);
  }
  return ctx;
}

describe("Cumplimiento legal, seguridad y lógica frontend (www)", () => {
  it("TC-F-01: no existen Read API Keys hardcodeadas y solo está configurado el nodo multisensor del maestro", () => {
    // Given: archivos de configuración frontend y background runner
    const ctx = cargarEnSandbox(["js/config.js"]);
    const runner = fs.readFileSync(path.join(NATIVO, "alertas-fondo.js"), "utf8");
    // When: se inspeccionan los canales y variables base
    const canales = ctx.window.SDRT.CONFIG_BASE.canales;
    const vars = ctx.window.SDRT.VARS;
    // Then: no existe canal 1, canal 2 tiene clave vacía, y el mapeo coincide con 3 sensores + batería 2x18650
    assert.equal(canales[1], undefined);
    assert.equal(canales[2].clave, "");
    assert.equal(vars.turb.campo, 1);
    assert.equal(vars.turb.unidad, "NTU");
    assert.equal(vars.bat.campo, 2);
    assert.equal(vars.bat.unidad, "%");
    assert.equal(vars.ce.campo, 3);
    assert.equal(vars.ph.campo, 4);
    assert.equal(vars.vbat.campo, 5);
    assert.equal(vars.nivel, undefined);
    assert.ok(!runner.includes("USCN5VAXYV4HT3RO"));
    assert.ok(!runner.includes("6TKRPOF55DXXIC8E"));
    assert.ok(!runner.includes("3594066"));
    assert.ok(!runner.includes("AJ-SR04M"));
  });

  it("TC-F-02: existen privacidad.html, terminos.html, CSP y aviso de IA en index.html", () => {
    // Given: archivos HTML de la app web/móvil
    const indexHtml = fs.readFileSync(path.join(RAIZ_WEB, "index.html"), "utf8");
    const privHtml = fs.readFileSync(path.join(RAIZ_WEB, "privacidad.html"), "utf8");
    const termHtml = fs.readFileSync(path.join(RAIZ_WEB, "terminos.html"), "utf8");
    const asistJs = fs.readFileSync(path.join(RAIZ_WEB, "js/asistente.js"), "utf8");
    // When / Then: verificamos presencia de elementos legales y de seguridad obligatorios
    assert.match(indexHtml, /Content-Security-Policy/);
    assert.match(indexHtml, /href="privacidad\.html"/);
    assert.match(indexHtml, /href="terminos\.html"/);
    assert.match(indexHtml, /Instituto Tecnológico de Villahermosa/);
    assert.match(indexHtml, /Google Gemini vía servidor Render/);
    assert.ok(asistJs.includes("nota.hidden = mensajes.length > 0"));
    assert.match(privHtml, /Instituto Tecnológico de Villahermosa/);
    assert.match(termHtml, /Deslinde de responsabilidad/);
  });

  it("TC-F-03: borrarDatosLocales elimina solo claves sdrt2_* y limpia caché sin borrar datos ajenos", async () => {
    // Given: storage con claves de SDRT y una clave externa ajena
    let cacheLimpia = false;
    const ctx = cargarEnSandbox(["js/legal.js"]);
    ctx.window.SDRT.cache = { limpiar: async () => { cacheLimpia = true; } };
    ctx.localStorage.setItem("sdrt2_tema", '"oscuro"');
    ctx.localStorage.setItem("sdrt2_notas", "[]");
    ctx.localStorage.setItem("otra_app_key", "conservar");
    ctx.sessionStorage.setItem("sdrt2_chat_ia", "[]");
    // When: se invoca borrarDatosLocales
    const res = await ctx.window.SDRT.borrarDatosLocales();
    // Then: borra claves sdrt2_*, vacía caché y conserva otra_app_key
    assert.equal(res.localStorage, 2);
    assert.equal(res.sessionStorage, 1);
    assert.equal(res.indexedDB, true);
    assert.equal(cacheLimpia, true);
    assert.equal(ctx.localStorage.getItem("otra_app_key"), "conservar");
    assert.equal(ctx.localStorage.getItem("sdrt2_tema"), null);
  });

  it("TC-F-04: resolverModo respeta fronteras de 31, 62 y 100 días", () => {
    // Given: módulo config.js cargado
    const ctx = cargarEnSandbox(["js/config.js"]);
    const { resolverModo } = ctx.window.SDRT;
    const D = 864e5;
    // When / Then: fronteras exactas de días
    assert.equal(resolverModo("auto", 0, 31 * D), "crudo");
    assert.equal(resolverModo("auto", 0, 32 * D), "p10");
    assert.equal(resolverModo("auto", 0, 100 * D), "p10");
    assert.equal(resolverModo("auto", 0, 101 * D), "p60");
    assert.equal(resolverModo("crudo", 0, 62 * D), "crudo");
    assert.equal(resolverModo("crudo", 0, 63 * D), "p10");
  });

  it("TC-F-05: contraste WCAG AA (>= 4.5:1) en --tinta-3 y .insignia de estilos.css", () => {
    // Given: hoja de estilos compilada
    const css = fs.readFileSync(path.join(RAIZ_WEB, "css/estilos.css"), "utf8");
    const mTinta3 = /--tinta-3:\s*(#[0-9a-fA-F]{6})/.exec(css);
    const mFondo = /--fondo:\s*(#[0-9a-fA-F]{6})/.exec(css);
    const mInsignia = /\.insignia\s*\{[^}]*background-color:\s*(#[0-9a-fA-F]{6})/.exec(css);
    // When: se calculan los ratios WCAG
    assert.ok(mTinta3 && mFondo && mInsignia);
    const rTinta3 = contraste(mTinta3[1], mFondo[1]);
    const rInsignia = contraste("#ffffff", mInsignia[1]);
    // Then: ambos cumplen WCAG AA (>= 4.5:1)
    assert.ok(rTinta3 >= 4.5, `Contraste --tinta-3 insuficiente: ${rTinta3}`);
    assert.ok(rInsignia >= 4.5, `Contraste .insignia insuficiente: ${rInsignia}`);
  });

  it("TC-F-06: actualización OTA sin cable presente en web y app solo para el Sistema Multisensor", () => {
    // Given: index.html, nodo-usb.js y carpeta firmware/ sincronizados en www
    const indexHtml = fs.readFileSync(path.join(RAIZ_WEB, "index.html"), "utf8");
    const nodoJs = fs.readFileSync(path.join(RAIZ_WEB, "js/nodo-usb.js"), "utf8");
    const infoJson = JSON.parse(fs.readFileSync(path.join(RAIZ_WEB, "firmware/info.json"), "utf8"));
    const bin2 = fs.readFileSync(path.join(RAIZ_WEB, "firmware/sistema2.bin"));
    // When / Then: sección OTA visible y sin referencias al Sistema 1
    assert.match(indexHtml, /id="sec-ota-wifi"/);
    assert.match(indexHtml, /id="ota-descargar"/);
    assert.match(indexHtml, /http:\/\/192\.168\.4\.1\/#ota/);
    assert.ok(!indexHtml.includes("Sistema 1"));
    assert.ok(nodoJs.includes("iniciarOtaWifi"));
    assert.equal(infoJson["1"], undefined);
    assert.equal(infoJson["2"].archivo, "sistema2.bin");
    assert.equal(infoJson["2"].sha256.length, 64);
    assert.ok(bin2.includes(Buffer.from("@@SDRT_FW_SYS=2@@")));
    assert.ok(!bin2.includes(Buffer.from("@@SDRT_FW_SYS=1@@")));
  });

  it("TC-S-F1: binario público de firmware no contiene secretos embebidos", () => {
    const secretosPath = path.join(__dirname, "..", "..", "firmware", "Sistema_2_Drive", "Secretos.h");
    if (!fs.existsSync(secretosPath)) return;
    const txt = fs.readFileSync(secretosPath, "utf8");
    const rx = /^\s*#define\s+(WIFI_SSID|WIFI_PASSWORD|TS_WRITE_API_KEY_1|TS_WRITE_API_KEY_2|OTA_PASSWORD|OTA_AP_PASSWORD)\s+"([^"]+)"/gm;
    const secretos = [];
    let m;
    while ((m = rx.exec(txt)) !== null) {
      if (m[2].length >= 4 && !/^(NOMBRE_|CONTRASENA_|ELEGIR_|XXXX)/.test(m[2])) {
        secretos.push({ nombre: m[1], valor: Buffer.from(m[2], "utf8") });
      }
    }
    const bin = fs.readFileSync(path.join(RAIZ_WEB, "firmware/sistema2.bin"));
    for (const s of secretos) {
      assert.ok(!bin.includes(s.valor), `sistema2.bin contiene el secreto ${s.nombre}`);
    }
  });

  it("TC-S-F2: frontend sin unpkg remoto, sin contraseñas WiFi en localStorage, sin prototype pollution y con defensa CSV", () => {
    const indexHtml = fs.readFileSync(path.join(RAIZ_WEB, "index.html"), "utf8");
    const nodoJs = fs.readFileSync(path.join(RAIZ_WEB, "js/nodo-usb.js"), "utf8");
    const conectarJs = fs.readFileSync(path.join(RAIZ_WEB, "js/conectar.js"), "utf8");
    const exportarJs = fs.readFileSync(path.join(RAIZ_WEB, "js/exportar.js"), "utf8");

    assert.ok(!indexHtml.includes("unpkg.com"), "CSP no debe incluir unpkg.com");
    assert.ok(!nodoJs.includes("unpkg.com"), "nodo-usb.js debe usar vendor/esptool-js.bundle.js local");
    assert.ok(fs.existsSync(path.join(RAIZ_WEB, "vendor/esptool-js.bundle.js")));
    assert.ok(!conectarJs.includes("localStorage.setItem(CLAVE_MEM"), "conectar.js no debe persistir contraseñas WiFi en localStorage");
    assert.ok(conectarJs.includes("sessionStorage.setItem(CLAVE_MEM"));
    assert.ok(exportarJs.includes("/^[=+\\-@\\t\\r]/"), "exportar.js debe neutralizar CSV Formula Injection");

    // Prototype pollution check en config.js
    const ctx = cargarEnSandbox(["js/config.js"]);
    ctx.localStorage.setItem("sdrt2_config", '{"canales":{"__proto__":{"polluted":true}}}');
    ctx.window.SDRT.config();
    assert.equal(({}).polluted, undefined);
  });

  it("TC-S-F3: ActualizadorPlugin y file_paths.xml mantienen restricciones de dominio, SHA-256 obligatorio y rutas acotadas", () => {
    const pluginPath = path.join(__dirname, "..", "android", "app", "src", "main", "java", "com", "sdrt", "lagunailusiones", "ActualizadorPlugin.java");
    const pathsXmlPath = path.join(__dirname, "..", "android", "app", "src", "main", "res", "xml", "file_paths.xml");
    const plugin = fs.readFileSync(pluginPath, "utf8");
    const pathsXml = fs.readFileSync(pathsXmlPath, "utf8");

    assert.ok(plugin.includes("abrirConexionSegura"), "Debe validar redirecciones dentro del origen oficial");
    assert.ok(plugin.includes("MAX_UNZIP_BYTES"), "Debe proteger contra zip bomb");
    assert.ok(!plugin.includes('!urlStr.startsWith("https://")'), "instalarApk no debe aceptar cualquier dominio https://");
    assert.ok(!pathsXml.includes('path="."'), "file_paths.xml no debe exponer la raíz completa");
  });

  it("TC-F-07: curvas.js define los 3 sensores activos del maestro y calcula regresión lineal, R² y casos frontera", () => {
    // Given: módulo curvas.js cargado en sandbox
    const ctx = cargarEnSandbox(["js/curvas.js"]);
    const { SENSORES, regresionLineal, calidadR2 } = ctx.window.SDRT.curvas;
    // When: se ajusta una curva lineal exacta con buffers de pH (4, 7, 10) y casos borde
    const regPh = regresionLineal([
      { x: 3.04, y: 4.00 },
      { x: 2.50, y: 7.00 },
      { x: 1.96, y: 10.00 },
    ]);
    const reg1pto = regresionLineal([{ x: 2.5, y: 7.0 }]);
    const regConstX = regresionLineal([{ x: 2.5, y: 4.0 }, { x: 2.5, y: 7.0 }]);
    // Then: existen los 3 sensores (sin ultrasónico), la pendiente/intercepto/R² son exactos y los casos borde devuelven null
    assert.deepEqual(Object.keys(SENSORES).sort(), ["ce", "ph", "turb"]);
    assert.ok(regPh && Math.abs(regPh.m - (-1 / 0.18)) < 1e-6);
    assert.ok(Math.abs(regPh.r2 - 1) < 1e-9);
    assert.ok(regPh.rmse < 1e-9);
    assert.equal(calidadR2(regPh.r2).texto, "Excelente");
    assert.equal(calidadR2(0.96).texto, "Aceptable");
    assert.equal(calidadR2(0.85).texto, "Revisar sensor/buffers");
    assert.equal(reg1pto, null);
    assert.equal(regConstX, null);
  });

  it("TC-F-08: index.html y docs incluyen curvas de calibración y diagrama con 2×18650 + LM2596 sin ultrasónico", () => {
    // Given: index.html sincronizado en www y (en monorepo local) archivo standalone en docs/
    const indexHtml = fs.readFileSync(path.join(RAIZ_WEB, "index.html"), "utf8");
    const diagPath = path.join(__dirname, "..", "..", "docs", "Diagrama_Conexiones_Maestro.html");
    const diagHtml = fs.existsSync(diagPath) ? fs.readFileSync(diagPath, "utf8") : null;
    // When / Then: verificamos diálogos, botones en menú, pines activos, 2x18650 + LM2596 y ausencia del ultrasónico
    assert.match(indexHtml, /id="dlg-curvas"/);
    assert.match(indexHtml, /id="dlg-diagrama"/);
    assert.match(indexHtml, /data-herr="dlg-curvas"/);
    assert.match(indexHtml, /data-herr="dlg-diagrama"/);
    for (const token of ["GPIO 34", "GPIO 35", "GPIO 36", "GPIO 39", "GPIO 13", "GPIO 14", "GPIO 27", "GPIO 33", "18650", "LM2596"]) {
      assert.ok(indexHtml.includes(token), `Falta ${token} en el diagrama de index.html`);
      if (diagHtml) assert.ok(diagHtml.includes(token), `Falta ${token} en docs/Diagrama_Conexiones_Maestro.html`);
    }
    assert.ok(!indexHtml.includes("AJ-SR04M"), "index.html no debe contener AJ-SR04M");
    assert.ok(!indexHtml.includes("GPIO 25"), "index.html no debe contener GPIO 25");
    if (diagHtml) {
      assert.ok(!diagHtml.includes("AJ-SR04M"), "Diagrama_Conexiones_Maestro.html no debe contener AJ-SR04M");
      assert.ok(!diagHtml.includes("GPIO 25"), "Diagrama_Conexiones_Maestro.html no debe contener GPIO 25");
    }
  });

  it("TC-F-09: alertas-fondo.js no envía notificaciones si el sensor lleva horas apagado, y sí avisa en eventos recientes", async () => {
    // Given: sandbox del BackgroundRunner con CapacitorKV, CapacitorNotifications y fetch simulados
    const src = fs.readFileSync(path.join(NATIVO, "alertas-fondo.js"), "utf8");
    const kv = new Map();
    const enviadas = [];
    let lecturaActual = null;
    const listeners = {};
    const ctx = {
      Date,
      Math,
      console,
      encodeURIComponent,
      parseFloat,
      isFinite,
      CapacitorKV: {
        get: (k) => (kv.has(k) ? { value: kv.get(k) } : { value: null }),
        set: (k, v) => kv.set(k, String(v)),
      },
      CapacitorNotifications: {
        schedule: async (lista) => { enviadas.push(...lista); },
      },
      fetch: async () => ({
        ok: true,
        text: async () => JSON.stringify(lecturaActual),
        json: async () => lecturaActual,
      }),
      addEventListener: (ev, fn) => { listeners[ev] = fn; },
    };
    vm.createContext(ctx);
    vm.runInContext(src, ctx);

    const ejecutar = () => new Promise((res, rej) => listeners.revisar(res, rej));
    const ahora = Date.now();

    // 1) Primera revisión: sensor encendido y Normal (inicializa memoria sin notificar)
    lecturaActual = { created_at: new Date(ahora - 60e3).toISOString(), field1: "10", field2: "80", field3: "450", field4: "7.2", field5: "7.8" };
    await ejecutar();
    assert.equal(enviadas.length, 0);

    // 2) Sensor apagado hace 3 horas, incluso con última lectura en Crítico: NO debe notificar nada
    lecturaActual = { created_at: new Date(ahora - 3 * 3600e3).toISOString(), field1: "150", field2: "5", field3: "450", field4: "4.5", field5: "6.4" };
    await ejecutar();
    assert.equal(enviadas.length, 0, "No debe enviar notificaciones cuando el sensor lleva horas apagado");

    // 3) Sensor recién desconectado (hace 15 min) tras estar encendido: sí avisa "sin datos" una sola vez
    kv.set("memoria", JSON.stringify({ 2: { est: 0, t: ahora - 20 * 60e3, caido: false } }));
    lecturaActual = { created_at: new Date(ahora - 15 * 60e3).toISOString(), field1: "12", field2: "80", field3: "450", field4: "7.2", field5: "7.8" };
    await ejecutar();
    assert.equal(enviadas.length, 1);
    assert.match(enviadas[0].title, /sin datos/i);

    // 4) Segunda revisión aún apagado: no repite aviso
    enviadas.length = 0;
    await ejecutar();
    assert.equal(enviadas.length, 0);

    // 5) Sensor se reconecta con lectura fresca (hace 1 min) en estado Crítico: avisa reconexión y Crítico
    lecturaActual = { created_at: new Date(ahora - 60e3).toISOString(), field1: "120", field2: "80", field3: "450", field4: "7.2", field5: "7.8" };
    await ejecutar();
    assert.equal(enviadas.length, 2);
    assert.ok(enviadas.some((n) => /Crítico/i.test(n.title)));
    assert.ok(enviadas.some((n) => /volvió a enviar datos/i.test(n.title)));
  });

  it("TC-F-10: diseño responsivo para celular, tablet y computadora en web y app Android", () => {
    const css = fs.readFileSync(path.join(RAIZ_WEB, "css/estilos.css"), "utf8");
    const manifest = fs.readFileSync(path.join(__dirname, "..", "android", "app", "src", "main", "AndroidManifest.xml"), "utf8");
    assert.ok(manifest.includes('android:resizeableActivity="true"'), "AndroidManifest debe permitir modo tablet/ventana redimensionable");
    assert.ok(!css.includes("grid-template-columns: repeat(3, 1fr)"), ".seg-sistemas no debe forzar 3 columnas vacías");
    assert.ok(!css.includes("#btn-tema { display: none !important; }"), "El botón de tema debe permanecer accesible en pantallas chicas");
    assert.ok(css.includes(".marca-barra"), "Debe incluir cabecera visual .marca-barra");
  });

  it("TC-F-11: mapa GPS de la Laguna de las Ilusiones proyecta coordenadas, calcula distancias y cumple CSP", () => {
    const ctx = cargarEnSandbox(["js/mapa.js"]);
    const M = ctx.window.SDRT.mapa;
    const indexHtml = fs.readFileSync(path.join(RAIZ_WEB, "index.html"), "utf8");
    const manifest = fs.readFileSync(path.join(__dirname, "..", "android", "app", "src", "main", "AndroidManifest.xml"), "utf8");

    // Proyección Web Mercator ida y vuelta exacta
    const p = M.latLngAMundo(M.CENTRO_LAGUNA.lat, M.CENTRO_LAGUNA.lng, 15);
    const vuelta = M.mundoALatLng(p.x, p.y, 15);
    assert.ok(Math.abs(vuelta.lat - M.CENTRO_LAGUNA.lat) < 1e-6);
    assert.ok(Math.abs(vuelta.lng - M.CENTRO_LAGUNA.lng) < 1e-6);

    // Distancia y rumbo entre Parque Tomás Garrido y Vaso Bonanza (~1.6–1.7 km al NE)
    const d = M.haversineMetros(M.PUNTOS_LAGUNA[0], M.PUNTOS_LAGUNA[4]);
    assert.ok(d > 1400 && d < 1900, `Distancia inesperada: ${d}`);
    assert.equal(M.rumboTexto(M.PUNTOS_LAGUNA[0], M.PUNTOS_LAGUNA[4]), "NE");

    // Integración HTML, CSP y permisos Android (solo primer plano)
    assert.match(indexHtml, /id="p-mapa"/);
    assert.match(indexHtml, /tile\.openstreetmap\.org/);
    assert.match(indexHtml, /server\.arcgisonline\.com/);
    assert.ok(manifest.includes('android.permission.ACCESS_FINE_LOCATION" />'));
    assert.ok(manifest.includes('ACCESS_BACKGROUND_LOCATION" tools:node="remove"'));
  });

  it("TC-F-12: autoría de residencia íntegra con watchdog y tablas móviles sin trampa de scroll vertical", () => {
    const ctx = cargarEnSandbox(["js/utilidades.js"]);
    const U = ctx.window.SDRT.u;
    const css = fs.readFileSync(path.join(RAIZ_WEB, "css/estilos.css"), "utf8");
    const appJs = fs.readFileSync(path.join(RAIZ_WEB, "js/app.js"), "utf8");

    assert.equal(U.firma(), 0x3d6f24d5, "La firma criptográfica de autoría debe permanecer intacta");
    assert.equal(U.autoria().autores.length, 2);
    assert.ok(appJs.includes("MutationObserver"), "app.js debe proteger #cr-sdrt con MutationObserver");
    assert.ok(css.includes(".tabla-scroll { max-height: none !important; overflow-x: auto; overflow-y: visible !important;"), "Las tablas en móvil no deben atrapar el scroll vertical");
  });

  it("TC-F-13: informe PDF incluye mapa/GPS, existe resumen rápido WhatsApp y exportación PDF del chat IA con tablas e imágenes", () => {
    const informeJs = fs.readFileSync(path.join(RAIZ_WEB, "js/informe.js"), "utf8");
    const exportarJs = fs.readFileSync(path.join(RAIZ_WEB, "js/exportar.js"), "utf8");
    const asistenteJs = fs.readFileSync(path.join(RAIZ_WEB, "js/asistente.js"), "utf8");
    const indexHtml = fs.readFileSync(path.join(RAIZ_WEB, "index.html"), "utf8");

    assert.ok(informeJs.includes("dibujarMapaLagunaPdf"), "informe.js debe dibujar e incrustar imagen del mapa GPS");
    assert.ok(informeJs.includes("Ubicación geográfica (GPS) del sitio"));
    assert.ok(exportarJs.includes("X.textoWhatsapp") && exportarJs.includes("X.whatsapp"));
    assert.match(indexHtml, /data-exportar="whatsapp"/);
    assert.match(indexHtml, /id="ia-exportar"/);
    assert.ok(asistenteJs.includes("exportarChatPdf") && asistenteJs.includes("doc.autoTable") && asistenteJs.includes("doc.addImage"));

    // Prueba funcional del formato de resumen WhatsApp
    const ctx = cargarEnSandbox(["js/config.js", "js/utilidades.js", "js/exportar.js"]);
    const txt = ctx.window.SDRT.exportar.textoWhatsapp({
      sistemas: [2],
      demo: false,
      analisis: {
        2: {
          ultima: { t: Date.now(), est: 0, turb: 12.4, ce: 260.5, ph: 8.12, bat: 85, vbat: 7.95 },
          ultimoCon: () => ({ t: Date.now(), est: 0, turb: 12.4, ce: 260.5, ph: 8.12, bat: 85, vbat: 7.95 }),
        },
      },
    });
    assert.match(txt, /Nodo SDRT/);
    assert.match(txt, /12\.4 NTU/);
    assert.match(txt, /https:\/\/maps\.google\.com\/\?q=/);
  });

  it("TC-S-F4: CSP estricta sin script-src unsafe-inline/unsafe-eval, sin scripts inline y Android endurecido", () => {
    const indexHtml = fs.readFileSync(path.join(RAIZ_WEB, "index.html"), "utf8");
    const manifest = fs.readFileSync(path.join(__dirname, "../android/app/src/main/AndroidManifest.xml"), "utf8");
    const netSec = fs.readFileSync(path.join(__dirname, "../android/app/src/main/res/xml/network_security_config.xml"), "utf8");

    assert.match(indexHtml, /script-src 'self';/, "script-src debe ser estrictamente 'self' sin unsafe-inline ni unsafe-eval");
    assert.doesNotMatch(indexHtml, /script-src[^;]*unsafe-inline/i);
    assert.doesNotMatch(indexHtml, /script-src[^;]*unsafe-eval/i);
    assert.doesNotMatch(indexHtml, /<script(?![^>]*\bsrc=)[^>]*>/i, "No debe haber bloques <script> inline en index.html");
    assert.doesNotMatch(indexHtml, /\son[a-z]+\s*=/i, "No debe haber manejadores de eventos inline on*= en index.html");
    assert.match(manifest, /android:allowBackup="false"/);
    assert.match(manifest, /ACCESS_BACKGROUND_LOCATION"[^>]*tools:node="remove"/);
    assert.match(netSec, /cleartextTrafficPermitted="false"/);
  });
});
