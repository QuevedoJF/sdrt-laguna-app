package com.sdrt.lagunailusiones;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;
import java.io.File;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        limpiarOtaObsoleta();
        registerPlugin(ActualizadorPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
    }

    /**
     * Si el usuario instaló un APK nuevo (versionCode distinto) o la carpeta OTA
     * fue eliminada, se restablece el serverBasePath por defecto de Capacitor
     * para cargar los assets embebidos del APK.
     */
    private void limpiarOtaObsoleta() {
        try {
            SharedPreferences capPrefs = getSharedPreferences("CapWebViewSettings", Context.MODE_PRIVATE);
            String rutaOta = capPrefs.getString("serverBasePath", "");
            if (rutaOta == null || rutaOta.isEmpty()) return;

            SharedPreferences otaPrefs = getSharedPreferences(ActualizadorPlugin.PREFS_OTA, Context.MODE_PRIVATE);
            long vcGuardado = otaPrefs.getLong(ActualizadorPlugin.KEY_APK_VC, -1L);
            long vcActual = ActualizadorPlugin.obtenerVersionCode(this);
            File dirOta = new File(rutaOta);

            if (vcGuardado != vcActual || !new File(dirOta, "index.html").isFile()) {
                capPrefs.edit().remove("serverBasePath").apply();
                ActualizadorPlugin.borrarRecursivo(new File(getFilesDir(), "ota"));
            }
        } catch (Exception ignored) {
            // Si algo falla, Capacitor continúa con los assets embebidos
        }
    }
}
