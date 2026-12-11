# Licencias de Software, Bibliotecas y Activos

Última actualización: 2026-12-10 · Proyecto: **Nodo SDRT · Laguna de las Ilusiones** (Instituto Tecnológico de Villahermosa).

## 1. Código propio del proyecto
- **Licencia:** MIT (ver archivo [LICENSE](../LICENSE)).
- **Titulares / Autores:** Equipo de residentes desarrolladores — Instituto Tecnológico de Villahermosa.

## 2. Bibliotecas Frontend (`sistema-web/vendor/` y USB)

| Biblioteca | Versión | Licencia | Autor / Proyecto | Notas |
|---|---|---|---|---|
| **Chart.js** | 4.4.4 | MIT | Chart.js Contributors | Gráficas interactivas (`vendor/chart.umd.js`) |
| **chartjs-adapter-date-fns** | 3.0.0 | MIT | chartjs-adapter-date-fns Contributors | Adaptador de ejes de fecha/hora |
| **chartjs-plugin-zoom** | 2.0.1 | MIT | chartjs-plugin-zoom Contributors | Zoom y paneo en gráficas |
| **Hammer.js** | 2.0.7 / 2.0.8 | MIT | Jorik Tangelder | Gestos táctiles para zoom |
| **jsPDF** | 2.5.2 | MIT | Parallax / jsPDF Contributors | Generación de informes PDF locales |
| **jsPDF-AutoTable** | 3.8.4 | MIT | Simon Bengtsson | Tablas estructuradas en informes PDF |
| **SheetJS Community Edition (`xlsx`)** | 0.20.3 | Apache-2.0 | SheetJS LLC | Exportación a Excel (`.xlsx`). Se conserva la cabecera de atribución original en `vendor/xlsx.full.min.js`. |
| **esptool-js** | 0.5.4 | Apache-2.0 | Espressif Systems | Actualización de firmware ESP32 vía Web Serial (`nodo-usb.js`) |

## 3. Dependencias de la App Móvil (`app-movil/package.json`)

| Paquete | Versión | Licencia | Proveedor |
|---|---|---|---|
| `@capacitor/core`, `@capacitor/cli`, `@capacitor/android` | ^9.x | MIT | Ionic / Capacitor |
| `@capacitor/app`, `@capacitor/filesystem`, `@capacitor/local-notifications`, `@capacitor/share` | ^9.x | MIT | Ionic / Capacitor |
| `@capacitor/background-runner` | ^4.1.0 | MIT | Ionic / Capacitor |

## 4. Firmware ESP32 (`platformio.ini`)

| Biblioteca / Plataforma | Versión | Licencia | Proveedor |
|---|---|---|---|
| `platform-espressif32` / Arduino-ESP32 | 7.0.1 | Apache-2.0 / LGPL-2.1 | Espressif Systems |
| `mathworks/ThingSpeak` | ^2.0.0 | BSD-3-Clause | The MathWorks, Inc. |

## 5. Tipografía, Íconos e Imágenes
- **Tipografía:** Exclusivamente fuentes del sistema del dispositivo (`Segoe UI`, `-apple-system`, `Roboto`, `Helvetica Neue`, `Arial`, `sans-serif`). No se incrustan ni redistribuyen fuentes de terceros.
- **Íconos SVG:** Trazos geométricos propios embebidos en `sistema-web/index.html`.
- **Íconos PNG / Splash:** Generados específicamente para el proyecto (`sistema-web/icons/` y `app-movil/resources/`).
