# Inventario de SDKs, APIs y Servicios de Terceros

Última actualización: 2026-12-10 · Proyecto: **Nodo SDRT · Laguna de las Ilusiones** (Instituto Tecnológico de Villahermosa).

| Servicio / SDK | Proveedor | Dónde se usa | Propósito | Datos que recibe | Obligatorio | Política / Referencia |
|---|---|---|---|---|---|---|
| **Google Gemini API** | Google LLC | `app-movil/servidor-ia/server.js` | Generar respuestas del asistente de IA sobre la laguna y los sensores | Pregunta del usuario (máx. 16 mensajes), base de conocimiento y resumen JSON de sensores | Opcional (solo si se abre el chat IA) | https://ai.google.dev/gemini-api/terms |
| **Render** | Render Services, Inc. | `sistema-web/js/config.js`, `asistente.js`, `thingspeak.js`, `alertas-fondo.js` | Alojar el backend proxy (`sdrt-asistente-laguna.onrender.com`) para IA y ThingSpeak | Peticiones HTTP al chat y telemetría; IP procesada en memoria para rate-limit | Sí (para IA y proxy de telemetría) | https://render.com/privacy |
| **ThingSpeak API** | The MathWorks, Inc. | `servidor-ia/server.js` (proxy) y `sistema-web/js/thingspeak.js` (canales propios) | Lectura de telemetría ambiental de los nodos ESP32 | ID de canal, rango de fechas y clave de lectura (solo datos de sensores) | Sí | https://www.mathworks.com/company/aboutus/policies_statements.html |
| **GitHub Pages / GitHub API** | GitHub, Inc. | `sistema-web/js/extras.js`, `index.html`, workflows CI | Hosting de la PWA y comprobación de versión del APK Android | Petición estándar HTTP al consultar el tag de release | Sí (web / aviso de actualización APK) | https://docs.github.com/site-policy/privacy-policies |
| **Telegram Bot API** | Telegram FZ-LLC | `sistema-web/js/nodo-usb.js` y firmware ESP32 | Envío opcional de alertas de calidad del agua al celular del usuario | Token del bot y Chat ID proporcionados voluntariamente por el usuario | Opcional | https://telegram.org/privacy |
| **Capacitor Plugins** (`android`, `app`, `background-runner`, `filesystem`, `local-notifications`, `share`) | Ionic / OutSystems | `app-movil/package.json`, `sistema-web/js/movil.js` | Empaquetado Android, notificaciones locales, guardado/compartición de PDF/Excel | Sin envío a terceros; operación 100 % local en el dispositivo | Sí (solo app Android) | https://capacitorjs.com/ |
| **CDNs de respaldo** (`cdn.jsdelivr.net`, `cdn.sheetjs.com`, `unpkg.com`) | jsDelivr / SheetJS / UNPKG | `index.html`, `exportar.js`, `nodo-usb.js` | Respaldo si faltan librerías en `vendor/` y carga de `esptool-js` al actualizar firmware por USB | Solicitud estándar de archivo estático JS | Solo fallback / USB | — |

## Controles técnicos aplicados
- **Cero trackers:** No se integran Google Analytics, Meta Pixel, Firebase Analytics ni SDKs de publicidad.
- **Permisos Android mínimos:** Se eliminan explícitamente los permisos de ubicación (`ACCESS_COARSE_LOCATION`, `ACCESS_FINE_LOCATION`, `ACCESS_BACKGROUND_LOCATION`) en `AndroidManifest.xml`.
- **Sin claves fijas en frontend:** La clave de Gemini y las claves de lectura por defecto de ThingSpeak residen exclusivamente en variables de entorno del backend (`servidor-ia`).
