package com.sdrt.lagunailusiones;

import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * Descarga el APK actualizado dentro de la propia app y abre el instalador
 * nativo de Android sin pasar por el navegador externo.
 */
@CapacitorPlugin(name = "Actualizador")
public class ActualizadorPlugin extends Plugin {

    private volatile boolean descargando = false;

    @PluginMethod
    public void instalarApk(PluginCall call) {
        String urlStr = call.getString("url", "");
        if (urlStr == null || !urlStr.startsWith("https://")) {
            call.reject("URL de actualización inválida.");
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
                URL url = new URL(urlStr);
                conn = (HttpURLConnection) url.openConnection();
                conn.setInstanceFollowRedirects(true);
                conn.setConnectTimeout(15000);
                conn.setReadTimeout(60000);
                conn.setRequestProperty("User-Agent", "SDRT-Laguna-App");
                conn.connect();

                int codigo = conn.getResponseCode();
                if (codigo != HttpURLConnection.HTTP_OK) {
                    call.reject("El servidor respondió HTTP " + codigo);
                    return;
                }

                long total = conn.getContentLengthLong();
                destino = new File(ctx.getCacheDir(), "SDRT-Laguna-Ilusiones-update.apk");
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
                        out.write(buf, 0, n);
                        leidos += n;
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
}
