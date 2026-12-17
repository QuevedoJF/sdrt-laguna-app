/* Service worker de la página (solo cuando se publica en internet o en localhost).
   - Assets estáticos (CSS/JS/vendor/iconos): Stale-While-Revalidate (recarga instantánea).
   - HTML (index.html, privacidad, términos): Network-First con respaldo en caché.
   - ThingSpeak y binarios .bin/.apk: siempre en red. */
const VERSION = "sdrt-3.13.4";
const BASE = ["./", "index.html", "privacidad.html", "terminos.html", "css/estilos.css", "manifest.webmanifest", "icons/icono-192.png", "icons/icono-512.png",
  "js/inicio.js", "js/config.js", "js/legal.js", "js/utilidades.js", "js/cache.js", "js/demo.js", "js/thingspeak.js", "js/analisis.js", "js/graficas.js",
  "js/tablas.js", "js/exportar.js", "js/informe.js", "js/extras.js", "js/calculadora.js", "js/curvas.js", "js/herramientas.js", "js/conectar.js", "js/movil.js", "js/asistente.js", "js/nodo-usb.js", "js/mapa.js", "js/app.js", "firmware/info.js",
  "vendor/chart.umd.js", "vendor/chartjs-adapter-date-fns.bundle.min.js", "vendor/hammer.min.js", "vendor/chartjs-plugin-zoom.min.js"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => Promise.all(BASE.map((u) => c.add(u).catch(() => {})))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || url.pathname.includes("/firmware/sistema") || url.pathname.endsWith(".apk")) return;

  const esHtml = e.request.mode === "navigate" || url.pathname.endsWith("/") || url.pathname.endsWith(".html");
  if (esHtml) {
    e.respondWith(
      fetch(e.request).then((r) => {
        if (r.ok) { const copia = r.clone(); caches.open(VERSION).then((c) => c.put(url.pathname, copia)); }
        return r;
      }).catch(() => caches.match(e.request, { ignoreSearch: true }))
    );
    return;
  }

  // Assets estáticos: devuelve de caché de inmediato y actualiza en segundo plano (ignoreSearch evita duplicados ?v=)
  e.respondWith(
    caches.open(VERSION).then((c) =>
      c.match(e.request, { ignoreSearch: true }).then((enCache) => {
        const red = fetch(e.request).then((r) => {
          if (r.ok) c.put(url.pathname, r.clone());
          return r;
        }).catch(() => enCache);
        return enCache || red;
      })
    )
  );
});
