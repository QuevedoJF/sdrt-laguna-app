/* =========================================================================
   SDRT · Mapa GPS interactivo de la Laguna de las Ilusiones
   - Proyección Web Mercator estándar sin dependencias externas (CSP-safe).
   - Capas Mapa (OpenStreetMap) y Satélite (Esri World Imagery) con respaldo offline.
   - Marcador en vivo del Nodo SDRT con estado (Normal/Alerta/Crítico/Sin datos) y lecturas.
   - GPS del usuario (distancia y rumbo al nodo), puntos de referencia de la laguna,
     edición rápida de ubicación del nodo (por GPS o tocando el mapa) y enlace a Google Maps.
   ========================================================================= */
(function (S) {
  "use strict";
  const U = S.u || {};
  const $ = (q) => document.querySelector(q);
  const CLAVE_NODO = "sdrt2_mapa_nodo";

  const CENTRO_LAGUNA = { lat: 18.0065, lng: -92.9308, zoom: 14 };
  const PUNTOS_LAGUNA = [
    { id: "garrido", nombre: "Parque Tomás Garrido", lat: 18.0029, lng: -92.9316, desc: "Malecón y espejo principal" },
    { id: "aguilas", nombre: "Mirador de las Águilas", lat: 18.0020, lng: -92.9344, desc: "Zona sur-oeste" },
    { id: "laventa", nombre: "Museo La Venta", lat: 18.0017, lng: -92.9355, desc: "Orilla oeste" },
    { id: "cencali", nombre: "Vaso Cencali", lat: 18.0086, lng: -92.9383, desc: "Brazo noroeste" },
    { id: "bonanza", nombre: "Vaso Bonanza", lat: 18.0152, lng: -92.9225, desc: "Zona norte / ITVH" },
  ];

  const CAPAS = {
    satelite: {
      nombre: "Satélite",
      url: (z, x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`,
      credito: "Imágenes © Esri, Maxar, Earthstar Geographics",
    },
    mapa: {
      nombre: "Mapa",
      url: (z, x, y) => `https://tile.openstreetmap.org/${z}/${x}/${y}.png`,
      credito: "Mapa © OpenStreetMap contributors",
    },
  };

  const ZOOM_MIN = 12;
  const ZOOM_MAX = 18;
  const TILE = 256;

  /* ---------------- Matemáticas Web Mercator y GPS ---------------- */
  function clampLat(lat) { return Math.max(-85.0511, Math.min(85.0511, lat)); }

  function latLngAMundo(lat, lng, zoom) {
    const scale = TILE * Math.pow(2, zoom);
    const x = ((lng + 180) / 360) * scale;
    const rad = (clampLat(lat) * Math.PI) / 180;
    const y = (0.5 - Math.log((1 + Math.sin(rad)) / (1 - Math.sin(rad))) / (4 * Math.PI)) * scale;
    return { x, y };
  }

  function mundoALatLng(x, y, zoom) {
    const scale = TILE * Math.pow(2, zoom);
    const lng = (x / scale) * 360 - 180;
    const n = Math.PI - (2 * Math.PI * y) / scale;
    const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
    return { lat, lng };
  }

  function haversineMetros(a, b) {
    const R = 6371000;
    const dLat = ((b.lat - a.lat) * Math.PI) / 180;
    const dLng = ((b.lng - a.lng) * Math.PI) / 180;
    const lat1 = (a.lat * Math.PI) / 180;
    const lat2 = (b.lat * Math.PI) / 180;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  function rumboTexto(desde, hacia) {
    const lat1 = (desde.lat * Math.PI) / 180;
    const lat2 = (hacia.lat * Math.PI) / 180;
    const dLng = ((hacia.lng - desde.lng) * Math.PI) / 180;
    const y = Math.sin(dLng) * Math.cos(lat2);
    const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
    const deg = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
    const dirs = ["N", "NE", "E", "SE", "S", "SO", "O", "NO"];
    return dirs[Math.round(deg / 45) % 8];
  }

  function fmtDist(m) {
    if (!isFinite(m)) return "—";
    return m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(2)} km`;
  }

  function leerNodo() {
    try {
      const raw = U.leer ? U.leer(CLAVE_NODO, null) : JSON.parse(localStorage.getItem(CLAVE_NODO) || "null");
      if (raw && isFinite(+raw.lat) && isFinite(+raw.lng) && Math.abs(+raw.lat) <= 90 && Math.abs(+raw.lng) <= 180) {
        return { lat: +raw.lat, lng: +raw.lng, origen: raw.origen || "Guardado" };
      }
    } catch (_) { /* default */ }
    return { lat: CENTRO_LAGUNA.lat, lng: CENTRO_LAGUNA.lng, origen: "Laguna de las Ilusiones" };
  }

  function guardarNodo(lat, lng, origen) {
    const val = { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)), origen: origen || "Manual" };
    try {
      if (U.guardar) U.guardar(CLAVE_NODO, val);
      else localStorage.setItem(CLAVE_NODO, JSON.stringify(val));
    } catch (_) { /* nada */ }
    return val;
  }

  /* ---------------- Estado del visor ---------------- */
  const st = {
    lat: CENTRO_LAGUNA.lat,
    lng: CENTRO_LAGUNA.lng,
    zoom: 15,
    capa: "satelite",
    nodo: leerNodo(),
    usuario: null, // { lat, lng, acc }
    poiActivo: null, // zona seleccionada desde los chips (evita saturar el mapa con etiquetas encimadas)
    watchId: null,
    modoMover: false,
    lectura: null, // { est, enLinea, turb, ce, ph, bat, edadTxt }
    tiles: new Map(),
    dom: null,
  };

  function asegurarDom() {
    if (st.dom) return st.dom;
    const visor = $("#mapa-visor");
    if (!visor) return null;
    st.dom = {
      visor,
      tiles: $("#mapa-tiles"),
      pines: $("#mapa-pines"),
      credito: $("#mapa-credito"),
      hud: $("#mapa-hud"),
      gpsEstado: $("#mapa-gps-estado"),
      nodoCoords: $("#mapa-nodo-coords"),
      btnGps: $("#mapa-btn-gps"),
      btnFijarGps: $("#mapa-btn-fijar-gps"),
      btnMover: $("#mapa-btn-mover"),
      lnkGmaps: $("#mapa-lnk-gmaps"),
      puntos: $("#mapa-puntos"),
    };
    return st.dom;
  }

  function latLngAPx(lat, lng, w, h) {
    const c = latLngAMundo(st.lat, st.lng, st.zoom);
    const p = latLngAMundo(lat, lng, st.zoom);
    return { x: w / 2 + (p.x - c.x), y: h / 2 + (p.y - c.y) };
  }

  function pxALatLng(px, py, w, h) {
    const c = latLngAMundo(st.lat, st.lng, st.zoom);
    return mundoALatLng(c.x + (px - w / 2), c.y + (py - h / 2), st.zoom);
  }

  function pintarTiles(d, w, h) {
    const z = Math.round(st.zoom);
    const c = latLngAMundo(st.lat, st.lng, z);
    const left = c.x - w / 2;
    const top = c.y - h / 2;
    const x0 = Math.floor(left / TILE) - 1;
    const y0 = Math.floor(top / TILE) - 1;
    const x1 = Math.floor((left + w) / TILE) + 1;
    const y1 = Math.floor((top + h) / TILE) + 1;
    const maxT = Math.pow(2, z);
    const capa = CAPAS[st.capa] || CAPAS.satelite;
    const visibles = new Set();

    for (let tx = x0; tx <= x1; tx++) {
      for (let ty = y0; ty <= y1; ty++) {
        if (ty < 0 || ty >= maxT) continue;
        const wx = ((tx % maxT) + maxT) % maxT;
        const clave = `${st.capa}/${z}/${wx}/${ty}`;
        visibles.add(clave);
        let img = st.tiles.get(clave);
        if (!img) {
          img = document.createElement("img");
          img.className = "mapa-tile";
          img.alt = "";
          img.decoding = "async";
          img.draggable = false;
          img.referrerPolicy = "no-referrer";
          img.src = capa.url(z, wx, ty);
          img.onerror = () => { img.classList.add("err"); };
          st.tiles.set(clave, img);
          d.tiles.appendChild(img);
        }
        img.style.transform = `translate(${Math.round(tx * TILE - left)}px, ${Math.round(ty * TILE - top)}px)`;
      }
    }
    for (const [k, img] of st.tiles.entries()) {
      if (!visibles.has(k)) {
        img.remove();
        st.tiles.delete(k);
      }
    }
    if (d.credito) d.credito.textContent = capa.credito;
  }

  function pintarPines(d, w, h) {
    const frag = document.createDocumentFragment();

    // Solo mostrar etiqueta de una zona si el usuario la seleccionó explícitamente (mantiene el mapa limpio)
    if (st.poiActivo) {
      const p = st.poiActivo;
      const pos = latLngAPx(p.lat, p.lng, w, h);
      if (pos.x >= -80 && pos.x <= w + 80 && pos.y >= -40 && pos.y <= h + 40) {
        const el = document.createElement("button");
        el.type = "button";
        el.className = "mapa-poi";
        el.style.transform = `translate(${Math.round(pos.x)}px, ${Math.round(pos.y)}px)`;
        el.title = `${p.nombre} — ${p.desc}`;
        el.innerHTML = `<i aria-hidden="true"></i><span>${U.esc ? U.esc(p.nombre) : p.nombre}</span>`;
        el.addEventListener("click", (ev) => {
          ev.stopPropagation();
          st.poiActivo = null;
          render();
        });
        frag.appendChild(el);
      }
    }

    // Ubicación GPS del usuario (si está activa)
    if (st.usuario) {
      const posU = latLngAPx(st.usuario.lat, st.usuario.lng, w, h);
      const uEl = document.createElement("div");
      uEl.className = "mapa-yo";
      uEl.style.transform = `translate(${Math.round(posU.x)}px, ${Math.round(posU.y)}px)`;
      uEl.title = `Tu ubicación GPS (±${Math.round(st.usuario.acc || 0)} m)`;
      uEl.innerHTML = `<span class="mapa-yo-halo"></span><span class="mapa-yo-pto"></span>`;
      frag.appendChild(uEl);
    }

    // Marcador en vivo del Nodo SDRT
    const posN = latLngAPx(st.nodo.lat, st.nodo.lng, w, h);
    const L = st.lectura;
    const estCls = !L || !L.enLinea ? "off" : L.est === 2 ? "e2" : L.est === 1 ? "e1" : "e0";
    const estTxt = !L ? "Sin datos" : !L.enLinea ? "Apagado / sin datos" : L.est === 2 ? "Crítico" : L.est === 1 ? "Alerta" : "Normal";
    const nEl = document.createElement("button");
    nEl.type = "button";
    nEl.className = `mapa-nodo ${estCls}`;
    nEl.style.transform = `translate(${Math.round(posN.x)}px, ${Math.round(posN.y)}px)`;
    nEl.setAttribute("aria-label", `Nodo SDRT (${estTxt})`);
    nEl.innerHTML = `<span class="mapa-nodo-pulso"></span><span class="mapa-nodo-pin"></span><span class="mapa-nodo-etq">Nodo SDRT</span>`;
    nEl.addEventListener("click", (ev) => {
      ev.stopPropagation();
      irA(st.nodo.lat, st.nodo.lng, Math.max(st.zoom, 16));
    });
    frag.appendChild(nEl);

    d.pines.replaceChildren(frag);
  }

  function pintarInfo(d) {
    const L = st.lectura;
    if (d.nodoCoords) {
      d.nodoCoords.textContent = `${st.nodo.lat.toFixed(5)}° N, ${Math.abs(st.nodo.lng).toFixed(5)}° O`;
    }
    if (d.lnkGmaps) {
      d.lnkGmaps.href = `https://www.google.com/maps/search/?api=1&query=${st.nodo.lat.toFixed(6)},${st.nodo.lng.toFixed(6)}`;
    }
    if (d.hud) {
      if (!L) {
        d.hud.innerHTML = `<b>Nodo SDRT</b><span>Esperando lecturas del sensor…</span>`;
      } else {
        const estTxt = !L.enLinea ? "Sin datos" : L.est === 2 ? "Crítico" : L.est === 1 ? "Alerta" : "Normal";
        const cls = !L.enLinea ? "off" : `e${L.est ?? 0}`;
        const datos = [
          L.turb != null ? `Turbidez ${U.fmt(L.turb, 1)} NTU` : "",
          L.ph != null ? `pH ${U.fmt(L.ph, 2)}` : "",
          L.ce != null ? `CE ${U.fmt(L.ce, 0)} µS/cm` : "",
          L.bat != null ? `Bat ${U.fmt(L.bat, 0)}%` : "",
        ].filter(Boolean).join(" · ");
        d.hud.innerHTML = `<div class="mapa-hud-cab"><b>Nodo SDRT</b><span class="mapa-badge ${cls}">${estTxt}</span></div><span class="mapa-hud-vals num">${datos || "Sin valores recientes"}</span>`;
      }
    }
    if (d.gpsEstado) {
      if (st.usuario) {
        const dist = haversineMetros(st.usuario, st.nodo);
        const dir = rumboTexto(st.usuario, st.nodo);
        d.gpsEstado.textContent = `GPS activo (±${Math.round(st.usuario.acc || 0)} m) · El nodo está a ${fmtDist(dist)} al ${dir}.`;
        if (d.btnFijarGps) d.btnFijarGps.disabled = false;
      } else if (!d.gpsEstado.dataset.err) {
        d.gpsEstado.textContent = "Activa el GPS para ver tu ubicación en la laguna y la distancia al nodo.";
        if (d.btnFijarGps) d.btnFijarGps.disabled = true;
      }
    }
  }

  function render() {
    const d = asegurarDom();
    if (!d) return;
    const w = d.visor.clientWidth;
    const h = d.visor.clientHeight;
    if (!w || !h) return;
    pintarTiles(d, w, h);
    pintarPines(d, w, h);
    pintarInfo(d);
  }

  function irA(lat, lng, zoom) {
    st.lat = clampLat(lat);
    st.lng = lng;
    if (zoom != null) st.zoom = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, Math.round(zoom)));
    render();
  }

  function ponerCapa(capa) {
    if (!CAPAS[capa] || st.capa === capa) return;
    st.capa = capa;
    document.querySelectorAll("[data-mapa-capa]").forEach((b) => {
      b.setAttribute("aria-pressed", String(b.dataset.mapaCapa === capa));
    });
    render();
  }

  function toggleGps() {
    const d = asegurarDom();
    if (!d) return;
    if (st.watchId != null) {
      navigator.geolocation.clearWatch(st.watchId);
      st.watchId = null;
      st.usuario = null;
      delete d.gpsEstado.dataset.err;
      if (d.btnGps) d.btnGps.setAttribute("aria-pressed", "false");
      render();
      return;
    }
    if (!("geolocation" in navigator)) {
      d.gpsEstado.dataset.err = "1";
      d.gpsEstado.textContent = "Este navegador o dispositivo no soporta GPS.";
      return;
    }
    delete d.gpsEstado.dataset.err;
    d.gpsEstado.textContent = "Buscando señal GPS…";
    if (d.btnGps) d.btnGps.setAttribute("aria-pressed", "true");
    let centroUnaVez = false;
    st.watchId = navigator.geolocation.watchPosition(
      (pos) => {
        st.usuario = { lat: pos.coords.latitude, lng: pos.coords.longitude, acc: pos.coords.accuracy };
        if (!centroUnaVez) {
          centroUnaVez = true;
          irA(st.usuario.lat, st.usuario.lng, 16);
        } else {
          render();
        }
      },
      (err) => {
        if (st.watchId != null) { navigator.geolocation.clearWatch(st.watchId); st.watchId = null; }
        if (d.btnGps) d.btnGps.setAttribute("aria-pressed", "false");
        d.gpsEstado.dataset.err = "1";
        d.gpsEstado.textContent = err.code === 1
          ? "Permiso de ubicación denegado. Actívalo en los ajustes del navegador o celular."
          : "No se pudo obtener la señal GPS. Intenta en exteriores.";
      },
      { enableHighAccuracy: true, maximumAge: 10000, timeout: 15000 }
    );
  }

  function fijarNodoEnGps() {
    if (!st.usuario) return;
    st.nodo = guardarNodo(st.usuario.lat, st.usuario.lng, "GPS del dispositivo");
    irA(st.nodo.lat, st.nodo.lng, 16);
  }

  function toggleMoverNodo() {
    const d = asegurarDom();
    if (!d) return;
    st.modoMover = !st.modoMover;
    d.visor.classList.toggle("modo-mover", st.modoMover);
    if (d.btnMover) {
      d.btnMover.setAttribute("aria-pressed", String(st.modoMover));
      d.btnMover.textContent = st.modoMover ? "Toca el mapa para ubicar…" : "Mover nodo en mapa";
    }
  }

  function enlazarInteraccion(d) {
    let arrastre = null;
    let movio = false;

    const iniciar = (x, y) => {
      arrastre = { x, y, c: latLngAMundo(st.lat, st.lng, st.zoom) };
      movio = false;
    };
    const mover = (x, y) => {
      if (!arrastre) return;
      const dx = x - arrastre.x;
      const dy = y - arrastre.y;
      if (Math.abs(dx) > 4 || Math.abs(dy) > 4) movio = true;
      const ll = mundoALatLng(arrastre.c.x - dx, arrastre.c.y - dy, st.zoom);
      st.lat = clampLat(ll.lat);
      st.lng = ll.lng;
      render();
    };
    const terminar = (ev) => {
      if (arrastre && !movio && st.modoMover && ev) {
        const rect = d.visor.getBoundingClientRect();
        const ll = pxALatLng(ev.clientX - rect.left, ev.clientY - rect.top, rect.width, rect.height);
        st.nodo = guardarNodo(ll.lat, ll.lng, "Ubicado en mapa");
        toggleMoverNodo();
        render();
      }
      arrastre = null;
    };

    d.visor.addEventListener("pointerdown", (e) => {
      if (e.target.closest("button, a")) return;
      const main = $("#principal");
      const enResumenTactil = e.pointerType === "touch" && main && main.dataset.seccion === "todo" && !st.modoMover;
      if (enResumenTactil) return; // En Resumen táctil prioriza el scroll vertical de la página
      d.visor.setPointerCapture(e.pointerId);
      iniciar(e.clientX, e.clientY);
    });
    d.visor.addEventListener("pointermove", (e) => {
      if (arrastre) mover(e.clientX, e.clientY);
    });
    d.visor.addEventListener("pointerup", terminar);
    d.visor.addEventListener("pointercancel", () => { arrastre = null; });

    d.visor.addEventListener("wheel", (e) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      irA(st.lat, st.lng, st.zoom + (e.deltaY < 0 ? 1 : -1));
    }, { passive: false });

    const on = (sel, fn) => { const el = $(sel); if (el) el.addEventListener("click", fn); };
    on("#mapa-zoom-in", () => irA(st.lat, st.lng, st.zoom + 1));
    on("#mapa-zoom-out", () => irA(st.lat, st.lng, st.zoom - 1));
    on("#mapa-centrar-nodo", () => { st.poiActivo = null; irA(st.nodo.lat, st.nodo.lng, 16); });
    on("#mapa-ver-laguna", () => { st.poiActivo = null; irA(CENTRO_LAGUNA.lat, CENTRO_LAGUNA.lng, CENTRO_LAGUNA.zoom); });
    on("#mapa-btn-gps", toggleGps);
    on("#mapa-btn-fijar-gps", fijarNodoEnGps);
    on("#mapa-btn-mover", toggleMoverNodo);
    document.querySelectorAll("[data-mapa-capa]").forEach((b) => {
      b.addEventListener("click", () => ponerCapa(b.dataset.mapaCapa));
    });

    if (d.puntos) {
      d.puntos.replaceChildren(...PUNTOS_LAGUNA.map((p) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "mapa-chip";
        btn.textContent = p.nombre;
        btn.title = p.desc;
        btn.addEventListener("click", () => {
          st.poiActivo = p;
          irA(p.lat, p.lng, 16);
        });
        return btn;
      }));
    }

    if ("ResizeObserver" in window) {
      new ResizeObserver(() => render()).observe(d.visor);
    } else {
      window.addEventListener("resize", render);
    }
  }

  function alPintar(E) {
    if (!E) return;
    const pulso = E.pulso && E.pulso[2] && E.pulso[2].filas;
    const A = E.analisis && E.analisis[2];
    const filas = (pulso && pulso.length) ? pulso : (A && A.F) || [];
    if (filas.length) {
      const u = filas[filas.length - 1];
      const enLineaS = (S.config && S.config().enLineaS) || 600;
      const enLinea = Date.now() - u.t <= enLineaS * 1000;
      const ultimo = (k) => {
        if (A && A.ultimoCon) { const f = A.ultimoCon(k); if (f && f[k] != null) return f[k]; }
        return u[k] != null ? u[k] : null;
      };
      st.lectura = {
        est: u.est,
        enLinea,
        turb: ultimo("turb"),
        ce: ultimo("ce"),
        ph: ultimo("ph"),
        bat: ultimo("bat"),
      };
    }
    render();
  }

  function iniciarNavegacion() {
    const nav = $("#nav-secciones");
    const main = $("#principal");
    if (!nav || !main) return;
    const botones = Array.from(nav.querySelectorAll("[data-sec]"));
    const activar = (sec) => {
      main.dataset.seccion = sec;
      botones.forEach((b) => b.setAttribute("aria-selected", String(b.dataset.sec === sec)));
      if (sec === "mapa" || sec === "todo") setTimeout(render, 20);
      if (sec === "graficas" || sec === "todo") setTimeout(() => window.dispatchEvent(new Event("resize")), 40);
    };
    botones.forEach((b) => b.addEventListener("click", () => activar(b.dataset.sec || "todo")));
    activar("todo");
  }

  function iniciar() {
    iniciarNavegacion();
    const d = asegurarDom();
    if (!d) return;
    enlazarInteraccion(d);
    st.lat = st.nodo.lat;
    st.lng = st.nodo.lng;
    render();
  }

  if (typeof document !== "undefined") {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", iniciar);
    else iniciar();
  }

  S.mapa = {
    CENTRO_LAGUNA,
    PUNTOS_LAGUNA,
    latLngAMundo,
    mundoALatLng,
    haversineMetros,
    rumboTexto,
    irA,
    ponerCapa,
    alPintar,
    render,
  };
})(window.SDRT);
