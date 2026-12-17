(function () {
  try {
    // Detectar si el dispositivo no tiene USB WebSerial (app Android o dispositivo táctil móvil)
    // El diseño y la distribución son 100% responsivos por tamaño de pantalla (celular, tablet y computadora).
    var cap = window.Capacitor;
    var nativa = !!(cap && (cap.isNativePlatform ? cap.isNativePlatform() : cap.platform && cap.platform !== "web"));
    var ua = navigator.userAgent || "";
    var ipad = /Macintosh/i.test(ua) && navigator.maxTouchPoints > 1;
    var tactil = window.matchMedia && matchMedia("(pointer: coarse)").matches && matchMedia("(hover: none)").matches;
    var sinUsb = nativa || ipad || /Android|iPhone|iPad|iPod|Mobile|Tablet|Silk|Kindle/i.test(ua) || !!(navigator.userAgentData && navigator.userAgentData.mobile) || tactil;
    window.SDRT_MOVIL = sinUsb;
    window.SDRT_TACTIL = tactil;
    if (sinUsb) document.documentElement.classList.add("es-movil");
    if (tactil) document.documentElement.classList.add("es-tactil");
    // "claro" u "oscuro" si el usuario lo eligió; si no (o "auto"), el mismo tema que el dispositivo
    var t = JSON.parse(localStorage.getItem("sdrt2_tema") || "null");
    if (t !== "claro" && t !== "oscuro") t = window.matchMedia && matchMedia("(prefers-color-scheme: dark)").matches ? "oscuro" : "claro";
    document.documentElement.setAttribute("data-tema", t);
  } catch (e) {
    document.documentElement.setAttribute("data-tema", "claro");
  }
})();
