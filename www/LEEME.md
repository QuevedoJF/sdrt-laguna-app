# Sistema web de monitoreo · Laguna de las Ilusiones (Nodo SDRT v2)

**Proyecto de residencia profesional (2026)**

Autores:
- María Guadalupe Ramos Izquierdo
- José Francisco Quevedo Hernández

> Si continúa o mejora este sistema, agregue su nombre en `S.COLABORADORES` (archivo `js/config.js`) y en la sección **Historial de cambios** al final de este archivo. Aparecerá en el PDF junto a los autores originales.
>
> El crédito de autoría forma parte del registro interno del sistema (página web y firmware). Si ese registro se altera o se elimina, la página no inicia, el PDF no se genera y el nodo no se conecta.

Monitoreo en vivo e histórico de los dos canales de ThingSpeak:

| Sistema | Canal | Contenido |
|---|---|---|
| Sistema 1 · Conductividad | 3594066 | CE (field1–2), RSSI, estado y seq |
| Sistema 2 · Multisensor | 3594101 | CE, turbidez, pH, nivel, RSSI, estado y seq |

Los campos son los mismos en ambos canales: 1 CE (µS/cm) · 2 voltaje CE (V) · 3 turbidez (V) · 4 pH · 5 nivel (cm) · 6 estado (0 verde, 1 amarillo, 2 rojo) · 7 RSSI (dBm) · 8 número de lectura (seq).

## Abrirlo

No necesita instalación ni servidor: **doble clic en `index.html`** (Chrome, Edge o Firefox). Necesita internet para leer ThingSpeak.
Las librerías vienen incluidas en `vendor/`; si faltan, se cargan desde el CDN.

Para usarlo en el celular: copie la carpeta completa `sistema-web/` (no solo el HTML) o publíquela en un hosting estático (GitHub Pages, Netlify).

> Las Read API Keys quedan escritas en `js/config.js`. Si publica la carpeta en internet, cualquiera podrá leer los canales. Para uso local no hay problema.

## Estructura

```
sistema-web/
├─ index.html          estructura de la página y diálogos
├─ css/estilos.css     tema claro/oscuro, responsivo, modo presentación (sigue DESIGN.md)
├─ js/
│  ├─ config.js        canales, umbrales, rangos de tiempo y resolución (valores de fábrica)
│  ├─ utilidades.js    formato es-MX, estadística, DOM, carga de librerías
│  ├─ cache.js         caché en IndexedDB de los días ya cerrados
│  ├─ thingspeak.js    API REST: paginación por día, average=10/60, reintentos, errores
│  ├─ demo.js          datos de ejemplo (simulados y marcados como tales)
│  ├─ analisis.js      huecos, reinicios, WiFi, eventos, semáforo, estadísticas, tendencia, CE a 25 °C
│  ├─ graficas.js      Chart.js: cursor/zoom sincronizados, franjas de estado, huecos
│  ├─ tablas.js        historial (filtros, orden, paginación) y bitácora (revisadas)
│  ├─ exportar.js      CSV, Excel (SheetJS) y PDF (jsPDF + autoTable)
│  └─ app.js           estado, carga, vistas y eventos
└─ vendor/             Chart.js 4.4.4, adaptador date-fns, chartjs-plugin-zoom 2.0.1 + Hammer,
                       SheetJS 0.20.3, jsPDF 2.5.2, jspdf-autotable 3.8.4
```

## Cómo resuelve el límite de 8 000 registros de ThingSpeak

- Cada consulta pide **un día UTC** (≈ 4 320 envíos a 20 s): siempre cabe. Si un bloque llega lleno, se parte en dos.
- **Hasta 31 días:** todos los envíos (crudo). **31–100 días:** promedios de 10 min (`average=10`). **Más de 100 días:** promedios de 1 h (`average=60`). En **Resolución** se puede forzar cualquiera de ellas.
- Los días cerrados se guardan en **IndexedDB**: la segunda consulta del mismo periodo no vuelve a descargarlos. El día en curso se completa de forma incremental (solo lo nuevo, cada 20 s).
- No se piden días anteriores a la creación del canal.
- En los promedios, el estado (field6) se redondea hacia arriba: si hubo una alerta en la hora, la hora se ve en alerta.

## Distribución de la pantalla

1. **Barra superior:** sistema (1 / 2 / Comparativa), periodo, Exportar y Ajustes. Nada más.
2. **Franja del nodo:** conexión, último envío, WiFi, cobertura, huecos, reinicios y seq.
3. **Cuerpo en dos columnas:** a la izquierda las tarjetas de calidad del agua (CE, pH, nivel, turbidez) y las gráficas; a la derecha, fijo al hacer scroll, **Alertas** (con un selector pequeño de tipo: todas, cambios de estado, cortes, WiFi, reinicios). En tablet y celular baja justo debajo de las tarjetas.
4. **Datos del periodo:** Estadísticas o Historial, en un mismo bloque con dos pestañas.

El voltaje CE y el RSSI son diagnóstico: el voltaje aparece dentro de la tarjeta de CE, el WiFi en la franja del nodo, y sus gráficas inician ocultas (se activan con su chip).

## Funciones

- **Vistas:** Sistema 1, Sistema 2 y Comparativa (las dos series en la misma escala).
- **En vivo:** En línea / Interrupción / Sin datos / Sin conexión, último envío, tiempo transcurrido, RSSI, % de paquetes recibidos, huecos, reinicios (cuando `seq` vuelve a empezar) y envíos perdidos. Se actualiza cada 20 s; **Pausar** la detiene.
- **Rangos:** 15/30/60 min · 5/12/24 h · hoy, ayer, 7 días · 2/4 semanas · mes actual, 3/6 meses · 1 año · personalizado.
- **Tarjetas:** valor actual, tendencia de los últimos 15 min, mínimo/máximo del periodo, escala con umbrales y referencia, semáforo con ícono y texto.
- **Gráficas:** cursor sincronizado, Ctrl + rueda o pellizco para zoom, desplazar o zoom por selección (sincronizado en todas), ocultar gráficas o series, franja de estado del nodo y bandas grises en las interrupciones (la línea se corta, nunca se interpola).
- **Estadísticas:** mínimo, máximo, promedio, mediana, desviación estándar y muestras válidas, más el % de tiempo en cada estado.
- **Historial:** tabla del periodo elegido arriba, con filtro por estado (y sistema en la comparativa), orden por columna y paginación.
- **Bitácora:** cambios de estado, cortes, caídas de WiFi (corte con `seq` que siguió avanzando o señal débil previa), señal débil sostenida y reinicios. Las nuevas llevan un punto azul; **Marcar revisadas** las da por vistas todas a la vez.
- **Exportar:** Excel con Resumen, Sistema 1, Sistema 2, Alertas e interrupciones y Temperatura · PDF con resumen, estadísticas, gráficas, alertas y observaciones · CSV rápido.
- **Ajustes** (engrane): Channel IDs, Read API Keys, tema claro/oscuro, datos de ejemplo y caché. Los umbrales se aplican automáticamente y se listan ahí como referencia. Se guarda en el navegador.
- Tema claro/oscuro (en Ajustes), modo presentación a pantalla completa, diseño para PC, tablet y celular.

## Datos de ejemplo

Mientras los canales no tengan lecturas, **Probar con datos de ejemplo** genera datos simulados con alertas, cortes y reinicios. Se marcan en pantalla, en el CSV, en el Excel y en el PDF como **DATOS DE EJEMPLO**. No los use para el informe.

## Historial de cambios

| Fecha | Quién | Cambio |
|---|---|---|
| 2026 | María Guadalupe Ramos Izquierdo y José Francisco Quevedo Hernández | Versión original: monitoreo en vivo e histórico, alertas, exportación a CSV/Excel e informe técnico en PDF. |
| dic 2026 | Residentes (v2.1.0) | Avisos por Telegram, calibración y actualización del nodo desde la página (USB), lecturas guardadas sin internet, notas de campo, valores de referencia NOM/FAO, resumen diario, aviso de tendencia, notificaciones, pantalla grande, ayuda y modo app (PWA). Para regenerar el programa incluido en la página: `python firmware/generar_firmware_web.py` después de compilar. |
| dic 2026 | Residentes (v2.2.0) | Menú Herramientas: calculadora química general (masa molar, soluciones, concentraciones, diluciones, estequiometría, pH y amortiguadores, gases, titulación, Beer-Lambert, unidades, conductividad), comparación estadística de dos periodos e historial de calibraciones con deriva del sensor. Pantalla completa de toda la página y vista “Solo valores” corregida. |
| dic 2026 | Residentes (v2.3.0) | Control de calidad de lecturas (imposibles y picos aislados, excluidos de estadísticas e informe). Nodo: aviso de posible falla de sensor, resumen semanal y recordatorio de mantenimiento por Telegram, comandos /limpio y /resumen. Comparación de periodos por mes, contra el año pasado y secas contra lluvias. Informe PDF con resumen semanal, temporadas, control de calidad y mantenimiento de sensores (el nodo anota limpiezas y calibraciones en el status de ThingSpeak). Vista “Solo valores” con los dos sistemas. |
