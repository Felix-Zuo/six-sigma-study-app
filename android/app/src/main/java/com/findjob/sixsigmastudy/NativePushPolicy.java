package com.findjob.sixsigmastudy;

import android.content.Context;
import android.content.SharedPreferences;
import android.util.AtomicFile;
import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import org.json.JSONObject;

/** App-private subscription identity only. Authentication stays in the Keystore connection. */
final class NativePushPolicy {
    static final long REFRESH_MS = 10 * 60_000L;
    private static AtomicFile file(Context context) {
        return new AtomicFile(new File(context.getNoBackupFilesDir(), "push-native-policy-v1.json"));
    }
    static JSONObject registeredState(String subscriptionId) throws Exception {
        if (subscriptionId == null || !subscriptionId.matches("[a-f0-9]{64}")) throw new IllegalArgumentException("Invalid subscription identity");
        return new JSONObject().put("subscriptionId", subscriptionId).put("reportedAt", 0);
    }
    static synchronized JSONObject read(Context context) throws Exception {
        AtomicFile file = file(context);
        if (!file.getBaseFile().exists()) return new JSONObject();
        byte[] data = file.readFully();
        if (data.length > 4096) throw new IllegalStateException("Invalid policy state");
        JSONObject state = new JSONObject(new String(data, StandardCharsets.UTF_8));
        registeredState(state.getString("subscriptionId"));
        return state;
    }
    private static void save(Context context, JSONObject state) throws Exception {
        AtomicFile file = file(context); FileOutputStream output = null;
        try { output = file.startWrite(); output.write(state.toString().getBytes(StandardCharsets.UTF_8)); file.finishWrite(output); }
        catch (Exception failure) { if (output != null) file.failWrite(output); throw failure; }
    }
    static synchronized void register(Context context, String subscriptionId) throws Exception {
        save(context, registeredState(subscriptionId));
    }
    static synchronized void clear(Context context) { file(context).delete(); }
    static synchronized void clearIfCurrent(Context context, String subscriptionId) throws Exception {
        if (subscriptionId.equals(read(context).optString("subscriptionId"))) clear(context);
    }
    static JSONObject currentPolicy(Context context) throws Exception {
        SharedPreferences prefs = DailyReminderScheduler.preferences(context);
        return policy(prefs.getBoolean("article", true), prefs.getBoolean("report", true), DailyReminderScheduler.notificationsAllowed(context));
    }
    static JSONObject policy(boolean article, boolean report, boolean notificationsAllowed) throws Exception {
        return new JSONObject().put("article", article).put("report", report).put("notificationsAllowed", notificationsAllowed);
    }
    private static String signature(JSONObject policy) throws Exception {
        return (policy.getBoolean("article") ? "1" : "0") + (policy.getBoolean("report") ? "1" : "0") + (policy.getBoolean("notificationsAllowed") ? "1" : "0");
    }
    static boolean shouldRefresh(JSONObject state, JSONObject policy, long now) throws Exception {
        if (!state.optString("subscriptionId").matches("[a-f0-9]{64}")) return false;
        long reportedAt = state.optLong("reportedAt", 0);
        return reportedAt <= 0 || now < reportedAt || now - reportedAt >= REFRESH_MS || !signature(policy).equals(state.optString("signature"));
    }
    static JSONObject payload(JSONObject state, JSONObject policy) throws Exception {
        String id = state.getString("subscriptionId"); registeredState(id);
        return new JSONObject().put("action", "native-policy").put("subscriptionId", id).put("nativeDaily", new JSONObject(policy.toString()));
    }
    static boolean acceptReceipt(JSONObject state, String subscriptionId, JSONObject policy, long now) throws Exception {
        if (!subscriptionId.equals(state.optString("subscriptionId"))) return false;
        state.put("reportedAt", now).put("signature", signature(policy)); return true;
    }
    static synchronized void reported(Context context, String subscriptionId, JSONObject policy, long now) throws Exception {
        JSONObject state = read(context);
        if (acceptReceipt(state, subscriptionId, policy, now)) save(context, state);
    }
}
