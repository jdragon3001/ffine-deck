package com.jacc.agentdeck;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import android.view.WindowManager;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/** What the web part cannot do itself: the Keystore and staying awake. Widgets and the Live Activity are iOS only. */
@CapacitorPlugin(name = "DeckNative")
public class DeckNative extends Plugin {
    private static final String ALIAS = "pairing";

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences("deck", Context.MODE_PRIVATE);
    }

    private SecretKey key() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        SecretKey key = (SecretKey) store.getKey(ALIAS, null);
        if (key != null) return key;
        KeyGenerator make = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        make.init(
            new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .build()
        );
        return make.generateKey();
    }

    @PluginMethod
    public void getSecret(PluginCall call) {
        JSObject out = new JSObject();
        String saved = prefs().getString(ALIAS, null);
        try {
            if (saved == null) {
                out.put("value", "");
            } else {
                byte[] all = Base64.decode(saved, Base64.NO_WRAP);
                Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
                cipher.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, all, 0, 12));
                out.put("value", new String(cipher.doFinal(all, 12, all.length - 12), StandardCharsets.UTF_8));
            }
            call.resolve(out);
        } catch (Exception e) {
            call.reject("keystore");
        }
    }

    @PluginMethod
    public void setSecret(PluginCall call) {
        String value = call.getString("value");
        if (value == null) {
            call.reject("value");
            return;
        }
        try {
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, key());
            byte[] iv = cipher.getIV();
            byte[] body = cipher.doFinal(value.getBytes(StandardCharsets.UTF_8));
            byte[] all = new byte[iv.length + body.length];
            System.arraycopy(iv, 0, all, 0, iv.length);
            System.arraycopy(body, 0, all, iv.length, body.length);
            prefs().edit().putString(ALIAS, Base64.encodeToString(all, Base64.NO_WRAP)).apply();
            call.resolve();
        } catch (Exception e) {
            call.reject("keystore");
        }
    }

    @PluginMethod
    public void removeSecret(PluginCall call) {
        prefs().edit().remove(ALIAS).apply();
        call.resolve();
    }

    @PluginMethod
    public void keepAwake(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        getActivity().runOnUiThread(() -> {
            if (on) getActivity().getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            else getActivity().getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            call.resolve();
        });
    }

    @PluginMethod
    public void info(PluginCall call) {
        JSObject out = new JSObject();
        out.put("name", Build.MODEL);
        out.put("env", "production");
        call.resolve(out);
    }

    @PluginMethod
    public void setSummary(PluginCall call) {
        call.resolve();
    }
}
