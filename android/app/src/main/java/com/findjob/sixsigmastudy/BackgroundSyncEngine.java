package com.findjob.sixsigmastudy;

import android.content.Context;
import android.content.pm.PackageInfo;
import android.os.Build;
import android.os.SystemClock;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.HashSet;
import java.util.Set;
import java.util.concurrent.atomic.AtomicBoolean;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONArray;
import org.json.JSONObject;

/** Bounded native HTTP synchronization; no WebView, model provider, desktop, or FCM dependency. */
final class BackgroundSyncEngine {
    private final Context context;
    private final AtomicBoolean stopped = new AtomicBoolean();
    private volatile HttpsURLConnection active;
    private JSONObject connection;
    private long started;
    BackgroundSyncEngine(Context context) { this.context = context.getApplicationContext(); }
    void stop() { stopped.set(true); HttpsURLConnection current = active; if (current != null) current.disconnect(); }
    private void current() throws Exception {
        if (stopped.get() || SystemClock.elapsedRealtime() - started > 100_000) throw new IllegalStateException("Background sync stopped");
        JSONObject saved = NativeConnectionStore.read(context);
        if (saved == null || !saved.optString("endpoint").equals(connection.optString("endpoint")) || !saved.optString("token").equals(connection.optString("token"))) throw new IllegalStateException("Connection changed");
    }
    interface Commit { void run() throws Exception; }
    private void commit(Commit action) throws Exception {
        synchronized (NativeConnectionStore.LOCK) { current(); action.run(); }
    }
    private static final class AuthFailure extends Exception {}
    private static final class Reply {
        final int status; final JSONObject data;
        Reply(int status, JSONObject data) { this.status = status; this.data = data; }
    }
    private Reply request(String path, JSONObject body, boolean publicManifest) throws Exception {
        return request(path, body, publicManifest, 15_000, 20_000);
    }
    private Reply request(String path, JSONObject body, boolean publicManifest, int connectTimeout, int readTimeout) throws Exception {
        current(); BackgroundSyncRules.path(path);
        HttpsURLConnection http = (HttpsURLConnection) new URL(BackgroundSyncRules.ENDPOINT + path).openConnection(); active = http;
        try {
            http.setInstanceFollowRedirects(false); http.setConnectTimeout(connectTimeout); http.setReadTimeout(readTimeout);
            http.setRequestProperty("Accept", "application/json"); http.setRequestProperty("Cache-Control", "no-store");
            if (!publicManifest) http.setRequestProperty("Authorization", "Bearer " + connection.getString("token"));
            if (body != null) {
                http.setRequestMethod("POST"); http.setDoOutput(true); http.setRequestProperty("Content-Type", "application/json");
                byte[] bytes = body.toString().getBytes(StandardCharsets.UTF_8); http.setFixedLengthStreamingMode(bytes.length);
                try (OutputStream output = http.getOutputStream()) { output.write(bytes); }
            }
            int status = http.getResponseCode();
            if (status == 401 || status == 403) throw new AuthFailure();
            if (status != 200 && status != 202 && status != 409 && status != 410) throw new IllegalStateException("Background service unavailable");
            String contentType = http.getContentType(); if (contentType == null || !contentType.contains("application/json")) throw new IllegalStateException("Invalid response type");
            try (InputStream input = status >= 400 ? http.getErrorStream() : http.getInputStream(); ByteArrayOutputStream output = new ByteArrayOutputStream()) {
                if (input == null) throw new IllegalStateException("Missing response");
                byte[] buffer = new byte[16_384]; int read;
                while ((read = input.read(buffer)) != -1) { if (stopped.get() || output.size() + read > 16 * 1024 * 1024) throw new IllegalStateException("Response interrupted"); output.write(buffer, 0, read); }
                current(); return new Reply(status, new JSONObject(output.toString(StandardCharsets.UTF_8.name())));
            }
        } finally { active = null; http.disconnect(); }
    }
    private JSONObject exact(String id) throws Exception {
        Reply response = request("/api/materials?id=" + URLEncoder.encode(id, "UTF-8"), null, false);
        JSONArray materials = response.data.getJSONArray("materials");
        if (response.status != 200 || response.data.getBoolean("hasMore") || materials.length() > 1) throw new IllegalStateException("Invalid exact material response");
        if (materials.length() == 0) return null;
        JSONObject material = materials.getJSONObject(0); BackgroundSyncRules.material(material);
        if (!id.equals(material.getString("id"))) throw new IllegalStateException("Material ID mismatch");
        commit(() -> BackgroundSyncStore.acceptRemote(context, material, true)); return material;
    }
    boolean run() throws Exception {
        started = SystemClock.elapsedRealtime(); connection = NativeConnectionStore.read(context);
        if (connection == null) return false;
        BackgroundSyncRules.connection(connection);
        refreshPushPolicy();
        if (!BackgroundSyncStore.read(context).optBoolean("initialized")) return false;
        boolean retry = false, activityUploaded = true;
        JSONArray snapshots = BackgroundSyncStore.values(BackgroundSyncStore.map(BackgroundSyncStore.read(context), "outActivities"));
        for (int i = 0; i < snapshots.length(); i++) {
            JSONObject snapshot = snapshots.getJSONObject(i);
            try {
                Reply response = request("/api/learning-activity", snapshot, false);
                if (response.status != 200 || !snapshot.getString("deviceId").equals(response.data.optString("deviceId"))
                    || !snapshot.getString("day").equals(response.data.optString("day")) || snapshot.getLong("revision") != response.data.optLong("acceptedRevision", -1)) throw new IllegalStateException("Activity receipt mismatch");
                commit(() -> BackgroundSyncStore.activityReceipt(context, snapshot));
            } catch (Exception failure) { current(); if (failure instanceof AuthFailure) throw failure; retry = true; activityUploaded = false; }
        }
        JSONArray materials = BackgroundSyncStore.values(BackgroundSyncStore.map(BackgroundSyncStore.read(context), "outMaterials"));
        for (int i = 0; i < materials.length(); i++) {
            JSONObject entry = materials.getJSONObject(i); if (entry.optBoolean("blocked")) continue;
            try {
                JSONObject body = new JSONObject(); body.put("material", entry.getJSONObject("material")); body.put("baseRevision", entry.getLong("baseRevision"));
                Reply response = request("/api/materials", body, false); JSONObject remote = response.data.getJSONObject("material");
                BackgroundSyncRules.material(remote);
                JSONObject sent = entry.getJSONObject("material");
                if (!sent.getString("id").equals(remote.getString("id")) || (response.status == 200 && !BackgroundSyncRules.materialReceiptMatches(sent, remote))) throw new IllegalStateException("Material receipt mismatch");
                if (response.status != 200 && response.status != 409) throw new IllegalStateException("Material not confirmed");
                commit(() -> BackgroundSyncStore.materialReceipt(context, entry, remote, response.status == 409));
            } catch (Exception failure) { current(); if (failure instanceof AuthFailure) throw failure; retry = true; }
        }
        String day = DailyReminderTime.dateAt(System.currentTimeMillis());
        if (BackgroundSyncRules.due(System.currentTimeMillis(), "article") && !BackgroundSyncStore.map(BackgroundSyncStore.read(context), "seen").has("daily-reading-" + day)) {
            try { exact("daily-reading-" + day); } catch (Exception failure) { current(); if (failure instanceof AuthFailure) throw failure; retry = true; }
        }
        if (BackgroundSyncRules.due(System.currentTimeMillis(), "report") && !BackgroundSyncStore.map(BackgroundSyncStore.read(context), "seen").has("daily-report-" + day)) {
            try {
                JSONObject report = exact("daily-report-" + day);
                // A tombstone is an existing report. Never regenerate it.
                if (report == null && activityUploaded && BackgroundSyncStore.map(BackgroundSyncStore.read(context), "outActivities").length() == 0) {
                    JSONObject body = new JSONObject(); body.put("date", day);
                    Reply response = request("/api/daily-report", body, false);
                    if (response.status == 200) { if (exact("daily-report-" + day) == null) retry = true; }
                    else if (response.status == 202) { /* Periodic job retries pending evidence without a tight polling loop. */ }
                    else if (!"material_deleted".equals(response.data.optJSONObject("error") == null ? "" : response.data.getJSONObject("error").optString("code"))) retry = true;
                }
            } catch (Exception failure) { current(); if (failure instanceof AuthFailure) throw failure; retry = true; }
        }
        try {
            String discovered = "";
            try { Reply marker = request("/api/materials?changeToken=1", null, false); String value = marker.data.optString("token"); if (marker.status == 200 && value.matches("[a-fA-F0-9]{64}")) discovered = value; }
            catch (Exception unsupported) { current(); if (unsupported instanceof AuthFailure) throw unsupported; /* Older services fall back to complete pagination. */ }
            final String token = discovered;
            JSONObject state = BackgroundSyncStore.read(context);
            boolean fresh = !token.isEmpty() && token.equals(state.optString("changeToken"))
                && System.currentTimeMillis() - state.optLong("fullScanAt", 0) < 24 * 60 * 60_000L;
            String cursor = state.optString("cursor", ""); Set<String> cursors = new HashSet<>();
            if (!cursor.isEmpty() && !token.equals(state.optString("scanToken"))) { cursor = ""; }
            if (cursor.isEmpty() && !fresh) commit(() -> BackgroundSyncStore.scan(context, token, false));
            for (int page = 0; !fresh && page < 100; page++) {
                Reply response = request("/api/materials?limit=20" + (cursor.isEmpty() ? "" : "&cursor=" + URLEncoder.encode(cursor, "UTF-8")), null, false);
                if (response.status != 200) throw new IllegalStateException("List not confirmed");
                JSONArray incoming = response.data.getJSONArray("materials"); if (incoming.length() > 20) throw new IllegalStateException("Invalid page size");
                for (int j = 0; j < incoming.length(); j++) { JSONObject material = incoming.getJSONObject(j); commit(() -> BackgroundSyncStore.acceptRemote(context, material, true)); }
                boolean more = response.data.getBoolean("hasMore"); cursor = more ? response.data.getString("cursor") : "";
                if (more && (cursor.isEmpty() || cursor.length() > 4096 || !cursors.add(cursor))) throw new IllegalStateException("Invalid cursor");
                final String next = cursor; commit(() -> BackgroundSyncStore.cursor(context, next));
                if (!more) { commit(() -> BackgroundSyncStore.scan(context, token, true)); break; }
                if (page == 99) retry = true;
            }
        } catch (Exception failure) { current(); if (failure instanceof AuthFailure) throw failure; retry = true; }
        try {
            JSONArray ready = BackgroundSyncStore.values(BackgroundSyncStore.map(BackgroundSyncStore.read(context), "notifications"));
            for (int i = 0; i < ready.length(); i++) {
                JSONObject material = ready.getJSONObject(i);
                commit(() -> { if (BackgroundDeliveryNotifications.material(context, material)) BackgroundSyncStore.notified(context, material.getString("id"), material.getLong("revision")); });
            }
        } catch (Exception failure) { current(); if (failure instanceof AuthFailure) throw failure; retry = true; }
        try {
            Reply response = request("/api/release", null, true);
            long code = response.data.getLong("versionCode"); String version = response.data.getString("version");
            PackageInfo installed = context.getPackageManager().getPackageInfo(context.getPackageName(), 0);
            long currentCode = Build.VERSION.SDK_INT >= 28 ? installed.getLongVersionCode() : installed.versionCode;
            if (response.status == 200 && code > currentCode && code > BackgroundSyncStore.read(context).optLong("releaseNotified", 0)
                && version.length() < 80 && response.data.optString("sha256").matches("[a-fA-F0-9]{64}")) {
                commit(() -> { if (BackgroundDeliveryNotifications.release(context, version)) BackgroundSyncStore.releaseNotified(context, code); });
            }
        } catch (Exception failure) { current(); if (failure instanceof AuthFailure) throw failure; retry = true; }
        NativeBackgroundSyncPlugin.changed(); return retry;
    }
    private void refreshPushPolicy() throws Exception {
        try {
            JSONObject state = NativePushPolicy.read(context), policy = NativePushPolicy.currentPolicy(context);
            long now = System.currentTimeMillis();
            if (!NativePushPolicy.shouldRefresh(state, policy, now)) return;
            String subscriptionId = state.getString("subscriptionId");
            Reply response = request("/api/push", NativePushPolicy.payload(state, policy), false, 5_000, 5_000);
            if (response.status == 410) { commit(() -> NativePushPolicy.clearIfCurrent(context, subscriptionId)); return; }
            if (response.status != 200 || !response.data.optBoolean("browserRegistered") || !subscriptionId.equals(response.data.optString("subscriptionId"))) return;
            commit(() -> NativePushPolicy.reported(context, subscriptionId, policy, System.currentTimeMillis()));
        } catch (Exception unavailable) {
            // Policy is advisory: expired server policy falls back to Web Push.
            // Its failure cannot block material downloads or activity uploads.
            current();
        }
    }
}
