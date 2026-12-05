package com.findjob.sixsigmastudy;

import android.content.Context;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import org.json.JSONObject;

/** One Keystore identity shared by foreground pairing and the independent background job. */
final class NativeConnectionStore {
    static final Object LOCK = new Object();
    private static final String ALIAS = "fly_view_connection_v1";
    private static final String PREFS = "fly_view_connection";
    private static SecretKey key() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore"); store.load(null);
        if (!store.containsAlias(ALIAS)) {
            KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
            generator.init(new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
            generator.generateKey();
        }
        return (SecretKey) store.getKey(ALIAS, null);
    }
    static boolean hasConnection(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).contains("connection");
    }
    static JSONObject read(Context context) throws Exception {
        synchronized (LOCK) {
            String stored = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("connection", null);
            if (stored == null) return null;
            JSONObject encrypted = new JSONObject(stored);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, Base64.decode(encrypted.getString("iv"), Base64.NO_WRAP)));
            return new JSONObject(new String(cipher.doFinal(Base64.decode(encrypted.getString("ciphertext"), Base64.NO_WRAP)), StandardCharsets.UTF_8));
        }
    }
    static void save(Context context, JSONObject connection) throws Exception {
        synchronized (LOCK) {
            JSONObject previous = read(context);
            boolean changed = previous == null || !previous.optString("endpoint").equals(connection.optString("endpoint"))
                || !previous.optString("token").equals(connection.optString("token"));
            if (changed) BackgroundSyncScheduler.clear(context);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding"); cipher.init(Cipher.ENCRYPT_MODE, key());
            JSONObject encrypted = new JSONObject();
            encrypted.put("ciphertext", Base64.encodeToString(cipher.doFinal(connection.toString().getBytes(StandardCharsets.UTF_8)), Base64.NO_WRAP));
            encrypted.put("iv", Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP));
            if (!context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString("connection", encrypted.toString()).commit()) throw new IOException("Connection not saved");
        }
        BackgroundSyncScheduler.ensure(context);
        DailyReminderScheduler.reconcile(context, true);
    }
    static void clear(Context context) throws Exception {
        synchronized (LOCK) {
            if (!context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().remove("connection").commit()) throw new IOException("Connection not cleared");
            BackgroundSyncScheduler.clear(context);
            DailyReminderScheduler.reconcile(context, true);
            KeyStore store = KeyStore.getInstance("AndroidKeyStore"); store.load(null);
            if (store.containsAlias(ALIAS)) store.deleteEntry(ALIAS);
        }
    }
}
