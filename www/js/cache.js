/* =========================================================================
   SDRT · Caché local en IndexedDB
   Guarda bloques diarios ya cerrados (no cambian) para no volver a pedirlos
   a ThingSpeak. Si IndexedDB no está disponible, usa memoria.
   ========================================================================= */
(function (S) {
  "use strict";
  const DB = "sdrt2", STORE = "bloques", VERSION = 1;
  let dbPromesa = null;
  const memoria = new Map();

  function abrir() {
    if (dbPromesa) return dbPromesa;
    dbPromesa = new Promise((ok) => {
      if (!("indexedDB" in window)) return ok(null);
      let req;
      try { req = indexedDB.open(DB, VERSION); } catch (_) { return ok(null); }
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
      };
      req.onsuccess = () => ok(req.result);
      req.onerror = () => ok(null);
      req.onblocked = () => ok(null);
    });
    return dbPromesa;
  }

  function tx(db, modo, fn) {
    return new Promise((ok, mal) => {
      const t = db.transaction(STORE, modo);
      const st = t.objectStore(STORE);
      const r = fn(st);
      t.oncomplete = () => ok(r && "result" in r ? r.result : undefined);
      t.onerror = () => mal(t.error);
      t.onabort = () => mal(t.error);
    });
  }

  S.cache = {
    async get(clave) {
      if (memoria.has(clave)) return memoria.get(clave);
      const db = await abrir();
      if (!db) return undefined;
      try {
        const v = await tx(db, "readonly", (st) => st.get(clave));
        if (v) memoria.set(clave, v);
        return v;
      } catch (_) { return undefined; }
    },
    async set(clave, valor) {
      memoria.set(clave, valor);
      const db = await abrir();
      if (!db) return;
      try { await tx(db, "readwrite", (st) => st.put(valor, clave)); } catch (_) { /* cuota llena: queda en memoria */ }
    },
    async limpiar() {
      memoria.clear();
      const db = await abrir();
      if (db) try { await tx(db, "readwrite", (st) => st.clear()); } catch (_) { /* nada */ }
    },
    async resumen() {
      const db = await abrir();
      let bloques = memoria.size;
      if (db) try { bloques = await tx(db, "readonly", (st) => st.count()); } catch (_) { /* nada */ }
      let usado = null;
      try { if (navigator.storage && navigator.storage.estimate) usado = (await navigator.storage.estimate()).usage; } catch (_) { /* nada */ }
      return { bloques, usado, persistente: !!db };
    },
  };
})(window.SDRT);
