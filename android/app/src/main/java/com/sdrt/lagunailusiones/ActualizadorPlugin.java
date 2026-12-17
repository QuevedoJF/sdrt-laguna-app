package com.sdrt.lagunailusiones;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.net.Uri;
import android.os.Build;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Locale;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/**
 * Actualizador nativo de la app Android:
 *  - aplicarOta: descarga el paquete web (www-bundle.zip), valida SHA-256,
 *    descomprime en almacenamiento interno y recarga Capacitor al instante
 *    sin cerrar la app ni pasar por Play Protect / instalador de paquetes.
 *  - instalarApk: respaldo para actualizaciones nativas (APK completo).
 */
@CapacitorPlugin(name = "Actualizador")
public class ActualizadorPlugin extends Plugin {

    static final String PREFS_OTA = "sdrt_ota";
    static final String KEY_APK_VC = "apk_version_code";
    private static final String PREFIJO_URL_PERMITIDO = "https://quevedojf.github.io/sdrt-laguna-app/";
    private static final long MAX_OTA_BYTES = 25L * 1024L * 1024L;
    private static final long MAX_APK_BYTES = 60L * 1024L * 1024L;
    private static final long MAX_UNZIP_BYTES = 50L * 1024L * 1024L;
    private static final int MAX_UNZIP_FILES = 500;
    private static final int MAX_REDIRECTS = 3;

    private volatile boolean descargando = false;

    @PluginMethod
    public void soportaOta(PluginCall call) {
        JSObject res = new JSObject();
        res.put("ok", true);
        call.resolve(res);
    }

    @PluginMethod
    public void aplicarOta(PluginCall call) {
        String urlStr = call.getString("url", "");
        String sha = call.getString("sha", "");
        String sha256Esperado = call.getString("sha256", "");

        if (urlStr == null || !urlStr.startsWith(PREFIJO_URL_PERMITIDO)) {
            call.reject("URL de actualización OTA no permitida.");
            return;
        }
        if (sha == null || !sha.matches("^[0-9a-fA-F]{7,40}$")) {
            call.reject("Identificador de versión inválido.");
            return;
        }
        if (sha256Esperado == null || !sha256Esperado.trim().matches("^[0-9a-fA-F]{64}$")) {
            call.reject("Falta la suma de verificación SHA-256 obligatoria.");
            return;
        }
        if (descargando) {
            call.reject("Ya hay una actualización en curso.");
            return;
        }
        descargando = true;

        new Thread(() -> {
            HttpURLConnection conn = null;
            File zipTemp = null;
            File dirDestino = null;
            try {
                Context ctx = getContext();
                conn = abrirConexionSegura(urlStr);

                int codigo = conn.getResponseCode();
                if (codigo != HttpURLConnection.HTTP_OK) {
                    call.reject("El servidor respondió HTTP " + codigo);
                    return;
                }

                long total = conn.getContentLengthLong();
                if (total > MAX_OTA_BYTES) {
                    call.reject("El paquete de actualización excede el tamaño permitido.");
                    return;
                }

                zipTemp = new File(ctx.getCacheDir(), "sdrt-ota-" + sha + ".zip");
                if (zipTemp.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    zipTemp.delete();
                }

                MessageDigest md = MessageDigest.getInstance("SHA-256");
                byte[] buf = new byte[8192];
                long leidos = 0;
                int ultimoPct = -1;
                boolean firmaVerificada = false;

                try (InputStream in = conn.getInputStream();
                     FileOutputStream out = new FileOutputStream(zipTemp)) {
                    int n;
                    while ((n = in.read(buf)) != -1) {
                        if (!firmaVerificada && n >= 2) {
                            if (buf[0] != 'P' || buf[1] != 'K') {
                                call.reject("El archivo descargado no es un paquete ZIP válido.");
                                return;
                            }
                            firmaVerificada = true;
                        }
                        leidos += n;
                        if (leidos > MAX_OTA_BYTES) {
                            call.reject("El paquete de actualización excede el tamaño permitido.");
                            return;
                        }
                        md.update(buf, 0, n);
                        out.write(buf, 0, n);
                        if (total > 0) {
                            int pct = (int) Math.min(100, (leidos * 100) / total);
                            if (pct != ultimoPct && (pct - ultimoPct >= 2 || pct == 100)) {
                                ultimoPct = pct;
                                JSObject ev = new JSObject();
                                ev.put("porcentaje", pct);
                                notifyListeners("progreso", ev);
                            }
                        }
                    }
                    out.flush();
                }

                String calculado = aHex(md.digest());
                if (!calculado.equalsIgnoreCase(sha256Esperado.trim())) {
                    call.reject("La verificación de integridad (SHA-256) falló.");
                    return;
                }

                File otaRoot = new File(ctx.getFilesDir(), "ota");
                dirDestino = new File(otaRoot, sha);
                borrarRecursivo(dirDestino);
                if (!dirDestino.mkdirs()) {
                    call.reject("No se pudo preparar la carpeta de actualización.");
                    return;
                }

                descomprimirSeguro(zipTemp, dirDestino);

                File indexHtml = new File(dirDestino, "index.html");
                File buildJson = new File(dirDestino, "build.json");
                if (!indexHtml.isFile() || !buildJson.isFile()) {
                    borrarRecursivo(dirDestino);
                    call.reject("El paquete descargado está incompleto.");
                    return;
                }

                SharedPreferences prefs = ctx.getSharedPreferences(PREFS_OTA, Context.MODE_PRIVATE);
                prefs.edit().putLong(KEY_APK_VC, obtenerVersionCode(ctx)).apply();

                final File carpetaActiva = dirDestino;
                limpiarOtrasOtas(otaRoot, carpetaActiva.getName());

                JSObject res = new JSObject();
                res.put("ok", true);
                call.resolve(res);

                // Limpiar caché de WebView y recargar Capacitor apuntando al nuevo directorio (persiste entre reinicios)
                getActivity().runOnUiThread(() -> {
                    if (getBridge() != null && getBridge().getWebView() != null) {
                        getBridge().getWebView().clearCache(true);
                    }
                    getBridge().setServerBasePath(carpetaActiva.getAbsolutePath());
                });
            } catch (Exception e) {
                if (dirDestino != null) borrarRecursivo(dirDestino);
                call.reject("No se pudo aplicar la actualización: " + e.getMessage());
            } finally {
                if (zipTemp != null && zipTemp.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    zipTemp.delete();
                }
                if (conn != null) conn.disconnect();
                descargando = false;
            }
        }).start();
    }

    @PluginMethod
    public void instalarApk(PluginCall call) {
        String urlStr = call.getString("url", "");
        if (urlStr == null || !urlStr.startsWith(PREFIJO_URL_PERMITIDO)) {
            call.reject("URL de actualización APK no permitida.");
            return;
        }
        if (descargando) {
            call.reject("Ya hay una descarga en curso.");
            return;
        }
        descargando = true;

        new Thread(() -> {
            HttpURLConnection conn = null;
            File destino = null;
            try {
                Context ctx = getContext();
                conn = abrirConexionSegura(urlStr);

                int codigo = conn.getResponseCode();
                if (codigo != HttpURLConnection.HTTP_OK) {
                    call.reject("El servidor respondió HTTP " + codigo);
                    return;
                }

                long total = conn.getContentLengthLong();
                if (total > MAX_APK_BYTES) {
                    call.reject("El archivo APK excede el tamaño máximo permitido.");
                    return;
                }
                File dirUpdates = new File(ctx.getCacheDir(), "updates");
                if (!dirUpdates.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    dirUpdates.mkdirs();
                }
                destino = new File(dirUpdates, "SDRT-Laguna-Ilusiones-update.apk");
                if (destino.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    destino.delete();
                }

                byte[] buf = new byte[8192];
                long leidos = 0;
                int ultimoPct = -1;
                boolean firmaVerificada = false;

                try (InputStream in = conn.getInputStream();
                     FileOutputStream out = new FileOutputStream(destino)) {
                    int n;
                    while ((n = in.read(buf)) != -1) {
                        if (!firmaVerificada && n >= 2) {
                            if (buf[0] != 'P' || buf[1] != 'K') {
                                call.reject("El archivo descargado no es un APK válido.");
                                return;
                            }
                            firmaVerificada = true;
                        }
                        leidos += n;
                        if (leidos > MAX_APK_BYTES) {
                            call.reject("El archivo APK excede el tamaño máximo permitido.");
                            return;
                        }
                        out.write(buf, 0, n);
                        if (total > 0) {
                            int pct = (int) Math.min(100, (leidos * 100) / total);
                            if (pct != ultimoPct && (pct - ultimoPct >= 2 || pct == 100)) {
                                ultimoPct = pct;
                                JSObject ev = new JSObject();
                                ev.put("porcentaje", pct);
                                notifyListeners("progreso", ev);
                            }
                        }
                    }
                    out.flush();
                }

                if (leidos < 100_000) {
                    call.reject("La descarga quedó incompleta.");
                    return;
                }

                Uri uri = FileProvider.getUriForFile(
                    ctx,
                    ctx.getPackageName() + ".fileprovider",
                    destino
                );
                Intent intent = new Intent(Intent.ACTION_VIEW);
                intent.setDataAndType(uri, "application/vnd.android.package-archive");
                intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(intent);

                JSObject res = new JSObject();
                res.put("ok", true);
                call.resolve(res);
            } catch (Exception e) {
                if (destino != null && destino.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    destino.delete();
                }
                call.reject("No se pudo descargar la actualización: " + e.getMessage());
            } finally {
                if (conn != null) conn.disconnect();
                descargando = false;
            }
        }).start();
    }

    static long obtenerVersionCode(Context ctx) {
        try {
            PackageInfo info = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                return info.getLongVersionCode();
            }
            //noinspection deprecation
            return info.versionCode;
        } catch (Exception e) {
            return 0L;
        }
    }

    static void borrarRecursivo(File f) {
        if (f == null || !f.exists()) return;
        if (f.isDirectory()) {
            File[] hijos = f.listFiles();
            if (hijos != null) {
                for (File h : hijos) borrarRecursivo(h);
            }
        }
        //noinspection ResultOfMethodCallIgnored
        f.delete();
    }

    private static void limpiarOtrasOtas(File otaRoot, String conservar) {
        File[] hijos = otaRoot.listFiles();
        if (hijos == null) return;
        for (File h : hijos) {
            if (!h.getName().equals(conservar)) borrarRecursivo(h);
        }
    }

    private static HttpURLConnection abrirConexionSegura(String urlInicial) throws IOException {
        String actual = urlInicial;
        for (int i = 0; i <= MAX_REDIRECTS; i++) {
            if (actual == null || !actual.startsWith(PREFIJO_URL_PERMITIDO)) {
                throw new IOException("Destino de descarga fuera del origen oficial permitido.");
            }
            URL url = new URL(actual);
            HttpURLConnection conn = (HttpURLConnection) url.openConnection();
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(60000);
            conn.setRequestProperty("User-Agent", "SDRT-Laguna-App");
            conn.connect();

            int code = conn.getResponseCode();
            if (code == HttpURLConnection.HTTP_MOVED_PERM ||
                code == HttpURLConnection.HTTP_MOVED_TEMP ||
                code == HttpURLConnection.HTTP_SEE_OTHER ||
                code == 307 || code == 308) {
                String loc = conn.getHeaderField("Location");
                conn.disconnect();
                if (loc == null || loc.isEmpty()) {
                    throw new IOException("Redirección sin destino.");
                }
                actual = new URL(url, loc).toString();
                continue;
            }
            return conn;
        }
        throw new IOException("Demasiadas redirecciones al descargar la actualización.");
    }

    private static void descomprimirSeguro(File zipFile, File destino) throws IOException {
        String destCanonical = destino.getCanonicalPath() + File.separator;
        byte[] buf = new byte[8192];
        long totalDescomprimido = 0;
        int totalArchivos = 0;
        try (ZipInputStream zis = new ZipInputStream(new BufferedInputStream(new FileInputStream(zipFile)))) {
            ZipEntry entry;
            while ((entry = zis.getNextEntry()) != null) {
                totalArchivos++;
                if (totalArchivos > MAX_UNZIP_FILES) {
                    throw new IOException("El paquete ZIP excede el número máximo de entradas permitidas.");
                }
                String nombre = entry.getName();
                if (nombre == null || nombre.isEmpty()) continue;
                File outFile = new File(destino, nombre);
                String outCanonical = outFile.getCanonicalPath();
                if (!outCanonical.startsWith(destCanonical)) {
                    throw new IOException("Entrada ZIP fuera de destino permitida.");
                }
                if (entry.isDirectory()) {
                    //noinspection ResultOfMethodCallIgnored
                    outFile.mkdirs();
                } else {
                    File padre = outFile.getParentFile();
                    if (padre != null && !padre.exists()) {
                        //noinspection ResultOfMethodCallIgnored
                        padre.mkdirs();
                    }
                    try (FileOutputStream fos = new FileOutputStream(outFile)) {
                        int n;
                        while ((n = zis.read(buf)) != -1) {
                            totalDescomprimido += n;
                            if (totalDescomprimido > MAX_UNZIP_BYTES) {
                                throw new IOException("El paquete ZIP excede el tamaño descomprimido máximo.");
                            }
                            fos.write(buf, 0, n);
                        }
                    }
                }
                zis.closeEntry();
            }
        }
    }

    private static String aHex(byte[] bytes) {
        StringBuilder sb = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) {
            sb.append(String.format(Locale.US, "%02x", b));
        }
        return sb.toString();
    }
}
