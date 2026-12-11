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
  it("TC-F-01: no existen Read API Keys de ThingSpeak hardcodeadas en config.js ni alertas-fondo.js", () => {
    // Given: archivos de configuración frontend y background runner
    const ctx = cargarEnSandbox(["js/config.js"]);
    const runner = fs.readFileSync(path.join(NATIVO, "alertas-fondo.js"), "utf8");
    // When: se inspeccionan las claves base
    const c1 = ctx.window.SDRT.CONFIG_BASE.canales[1].clave;
    const c2 = ctx.window.SDRT.CONFIG_BASE.canales[2].clave;
    // Then: ambas están vacías y no aparecen las claves antiguas en el runner
    assert.equal(c1, "");
    assert.equal(c2, "");
    assert.ok(!runner.includes("USCN5VAXYV4HT3RO"));
    assert.ok(!runner.includes("6TKRPOF55DXXIC8E"));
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

  it("TC-F-06: actualización OTA sin cable presente en web y app con binarios firmados", () => {
    // Given: index.html, nodo-usb.js y carpeta firmware/ sincronizados en www
    const indexHtml = fs.readFileSync(path.join(RAIZ_WEB, "index.html"), "utf8");
    const nodoJs = fs.readFileSync(path.join(RAIZ_WEB, "js/nodo-usb.js"), "utf8");
    const infoJson = JSON.parse(fs.readFileSync(path.join(RAIZ_WEB, "firmware/info.json"), "utf8"));
    const bin1 = fs.readFileSync(path.join(RAIZ_WEB, "firmware/sistema1.bin"));
    const bin2 = fs.readFileSync(path.join(RAIZ_WEB, "firmware/sistema2.bin"));
    // When / Then: sección OTA visible en web y app, y binarios firmados por circuito
    assert.match(indexHtml, /id="sec-ota-wifi"/);
    assert.match(indexHtml, /id="ota-descargar"/);
    assert.match(indexHtml, /http:\/\/192\.168\.4\.1\/#ota/);
    assert.ok(nodoJs.includes("iniciarOtaWifi"));
    assert.equal(infoJson["1"].archivo, "sistema1.bin");
    assert.equal(infoJson["2"].archivo, "sistema2.bin");
    assert.equal(infoJson["1"].sha256.length, 64);
    assert.equal(infoJson["2"].sha256.length, 64);
    assert.ok(bin1.includes(Buffer.from("@@SDRT_FW_SYS=1@@")));
    assert.ok(!bin1.includes(Buffer.from("@@SDRT_FW_SYS=2@@")));
    assert.ok(bin2.includes(Buffer.from("@@SDRT_FW_SYS=2@@")));
    assert.ok(!bin2.includes(Buffer.from("@@SDRT_FW_SYS=1@@")));
  });
});
