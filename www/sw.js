/* Service worker de la página (solo cuando se publica en internet o en localhost).
   Guarda la página para que abra rápido y funcione sin conexión; los datos de
   ThingSpeak siempre se piden en línea. Cambie VERSION al publicar cambios. */
const VERSION = "sdrt-2.6.4";
const BASE = ["./", "index.html", "privacidad.html", "terminos.html", "css/estilos.css", "manifest.webmanifest", "icons/icono-192.png", "icons/icono-512.png",
  "js/config.js", "js/legal.js", "js/utilidades.js", "js/cache.js", "js/demo.js", "js/thingspeak.js", "js/analisis.js", "js/graficas.js",
  "js/tablas.js", "js/exportar.js", "js/informe.js", "js/extras.js", "js/calculadora.js", "js/herramientas.js", "js/conectar.js", "js/movil.js", "js/asistente.js", "js/nodo-usb.js", "js/app.js", "firmware/info.js",
  "vendor/chart.umd.js", "vendor/chartjs-adapter-date-fns.bundle.min.js", "vendor/hammer.min.js", "vendor/chartjs-plugin-zoom.min.js"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => Promise.all(BASE.map((u) => c.add(u).catch(() => {})))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
// Red primero (para recibir siempre la versión nueva); si no hay internet, la copia guardada.
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || url.pathname.includes("/firmware/sistema") || url.pathname.endsWith(".apk")) return;
  e.respondWith(fetch(e.request).then((r) => {
    if (r.ok) { const copia = r.clone(); caches.open(VERSION).then((c) => c.put(e.request, copia)); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
