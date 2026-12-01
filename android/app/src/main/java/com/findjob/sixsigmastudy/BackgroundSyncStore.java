package com.findjob.sixsigmastudy;

import android.content.Context;
import android.util.AtomicFile;
import java.io.File;
import java.io.FileOutputStream;
import java.io.FileNotFoundException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Iterator;
import java.util.UUID;
import org.json.JSONArray;
import org.json.JSONObject;

/** App-private, backup-excluded durable outbox/inbox. No token is stored here. */
final class BackgroundSyncStore {
    private static final int MAX_BYTES = 20 * 1024 * 1024;
    private static AtomicFile file(Context context) { return new AtomicFile(new File(context.getNoBackupFilesDir(), "background-sync-v1.json")); }
    static synchronized JSONObject read(Context context) throws Exception {
        AtomicFile file = file(context);
        byte[] bytes;
        // openRead/readFully must run even when the base file is absent: AtomicFile
        // can recover its backup after a crash between rename and replacement.
        try { bytes = file.readFully(); } catch (FileNotFoundException missing) { return new JSONObject(); }
        if (bytes.length > MAX_BYTES) throw new IllegalStateException("Background queue too large");
        return new JSONObject(new String(bytes, StandardCharsets.UTF_8));
    }
    private static void save(Context context, JSONObject state) throws Exception {
        byte[] bytes = state.toString().getBytes(StandardCharsets.UTF_8);
        if (bytes.length > MAX_BYTES) throw new IllegalStateException("Background queue full");
        AtomicFile file = file(context); FileOutputStream output = null;
        try { output = file.startWrite(); output.write(bytes); file.finishWrite(output); }
        catch (Exception failure) { if (output != null) file.failWrite(output); throw failure; }
    }
    static synchronized void clear(Context context) { file(context).delete(); }
    static JSONObject map(JSONObject state, String name) throws Exception {
        JSONObject value = state.optJSONObject(name);
        if (value == null) { value = new JSONObject(); state.put(name, value); }
        return value;
    }
    static String digest(Object value) throws Exception {
        byte[] bytes = MessageDigest.getInstance("SHA-256").digest(value.toString().getBytes(StandardCharsets.UTF_8));
        StringBuilder result = new StringBuilder(); for (byte b : bytes) result.append(String.format(java.util.Locale.ROOT, "%02x", b & 255)); return result.toString();
    }
    static JSONArray values(JSONObject map) throws Exception {
        JSONArray result = new JSONArray(); Iterator<String> keys = map.keys(); while (keys.hasNext()) result.put(map.get(keys.next())); return result;
    }
    static synchronized void stage(Context context, JSONArray materials, JSONArray activities, JSONArray known) throws Exception {
        JSONObject state = read(context);
        stageState(state, materials, activities, known);
        save(context, state);
    }
    static void stageState(JSONObject state, JSONArray materials, JSONArray activities, JSONArray known) throws Exception {

        JSONObject queued = new JSONObject();
        JSONObject previous = map(state, "outMaterials");
        for (int i = 0; i < materials.length(); i++) {
            JSONObject entry = materials.getJSONObject(i), material = entry.getJSONObject("material");
            BackgroundSyncRules.material(material);
            if (entry.getLong("baseRevision") < 0 || entry.getLong("baseRevision") >= material.getLong("revision")) throw new IllegalArgumentException("Invalid base revision");
            String id = material.getString("id");
            long confirmed = map(state, "confirmedMaterials").optLong(id, 0);
            if (confirmed == material.getLong("revision")) continue;
            if (confirmed > entry.getLong("baseRevision") && confirmed < material.getLong("revision")) entry.put("baseRevision", confirmed);
            JSONObject old = previous.optJSONObject(id);
            // Keep a conflict paused until the JS layer resolves it into a new revision/base.
            if (old != null && old.optBoolean("blocked") && old.getJSONObject("material").getLong("revision") == material.getLong("revision")
                && old.getLong("baseRevision") == entry.getLong("baseRevision")) entry.put("blocked", true);
            queued.put(id, entry);
        }
        state.put("outMaterials", queued);
        JSONObject snapshots = new JSONObject();
        for (int i = 0; i < activities.length(); i++) {
            JSONObject snapshot = activities.getJSONObject(i); BackgroundSyncRules.activity(snapshot);
            snapshots.put(snapshot.getString("deviceId") + "/" + snapshot.getString("day"), snapshot);
        }
        state.put("outActivities", snapshots);
        JSONObject seen = map(state, "seen");
        // First staging seeds already-local IDs to avoid announcing the old library as new.
        if (!state.optBoolean("initialized")) {
            for (int i = 0; i < known.length(); i++) {
                JSONObject item = known.getJSONObject(i); String id = item.getString("id"); BackgroundSyncRules.id(id);
                if (item.getLong("revision") > 0) seen.put(id, item.getLong("revision"));
            }
            state.put("initialized", true);
        }

    }
    static synchronized void acceptRemote(Context context, JSONObject material, boolean announce) throws Exception {
        JSONObject state = read(context);
        acceptRemoteState(state, material, announce);
        save(context, state);
    }
    static void acceptRemoteState(JSONObject state, JSONObject material, boolean announce) throws Exception {
        BackgroundSyncRules.material(material);
        String id = material.getString("id"); long revision = material.getLong("revision");
        JSONObject seen = map(state, "seen"), inbox = map(state, "materials"), fingerprints = map(state, "fingerprints");
        long before = seen.optLong(id, 0);
        if (revision < before) return;
        String hash = digest(material);
        if (!hash.equals(fingerprints.optString(id))) { inbox.put(id, material); fingerprints.put(id, hash); }
        seen.put(id, revision);
        JSONObject notifications = map(state, "notifications");
        boolean report = dailyReport(id), pendingReport = report && notifications.has(id);
        if (!material.isNull("deletedAt") && material.has("deletedAt")) notifications.remove(id);
        else if (revision > before && (announce || pendingReport)) {
            // The daily ID is the delivery identity, including later manual edits.
            // A previously seen report with no pending alert is already delivered;
            // this also respects the durable seen/pending state from 0.10.0.
            // Until the first alert succeeds, keep its payload at the latest version.
            if (!report || before == 0 || pendingReport) notifications.put(id, material);
        }

    }
    static synchronized void materialReceipt(Context context, JSONObject sent, JSONObject remote, boolean conflict) throws Exception {
        JSONObject state = read(context);
        materialReceiptState(state, sent, remote, conflict);
        save(context, state);
    }
    static void materialReceiptState(JSONObject state, JSONObject sent, JSONObject remote, boolean conflict) throws Exception {
        BackgroundSyncRules.material(remote);
        JSONObject material = sent.getJSONObject("material"); String id = material.getString("id");
        JSONObject queue = map(state, "outMaterials"), current = queue.optJSONObject(id);
        if (current != null && current.getJSONObject("material").getLong("revision") == material.getLong("revision")
            && current.getLong("baseRevision") == sent.getLong("baseRevision")) {
            if (conflict) current.put("blocked", true); else queue.remove(id);
        }
        if (!conflict) {
            JSONObject receipt = new JSONObject(); receipt.put("id", id); receipt.put("revision", material.getLong("revision")); receipt.put("material", remote);
            map(state, "materialReceipts").put(id + "/" + material.getLong("revision"), receipt);
            JSONObject confirmed = map(state, "confirmedMaterials");
            confirmed.put(id, Math.max(confirmed.optLong(id, 0), material.getLong("revision")));
            if (current != null && current.getJSONObject("material").getLong("revision") > material.getLong("revision")
                && current.getLong("baseRevision") == sent.getLong("baseRevision")) current.put("baseRevision", material.getLong("revision"));
        }
        acceptRemoteState(state, remote, false);

    }
    static synchronized void activityReceipt(Context context, JSONObject sent) throws Exception {
        JSONObject state = read(context);
        activityReceiptState(state, sent);
        save(context, state);
    }
    static void activityReceiptState(JSONObject state, JSONObject sent) throws Exception {
        String key = sent.getString("deviceId") + "/" + sent.getString("day");
        JSONObject queue = map(state, "outActivities"), current = queue.optJSONObject(key);
        if (current != null && current.getLong("revision") == sent.getLong("revision")) queue.remove(key);
        JSONObject receipt = new JSONObject(); receipt.put("day", sent.getString("day")); receipt.put("deviceId", sent.getString("deviceId")); receipt.put("revision", sent.getLong("revision"));
        map(state, "activityReceipts").put(key + "/" + sent.getLong("revision"), receipt);
    }
    static synchronized JSONObject inbox(Context context) throws Exception {
        JSONObject state = read(context);
        JSONObject result = inboxState(state);
        save(context, state); return result;
    }
    static JSONObject inboxState(JSONObject state) throws Exception {
        JSONObject result = new JSONObject(), batch = new JSONObject();
        for (String name : new String[] {"materials", "materialReceipts", "activityReceipts"}) {
            JSONObject entries = map(state, name), hashes = new JSONObject(); result.put(name, values(entries));
            Iterator<String> keys = entries.keys(); while (keys.hasNext()) { String key = keys.next(); hashes.put(key, digest(entries.get(key))); }
            batch.put(name, hashes);
        }
        String batchId = UUID.randomUUID().toString();
        // A new snapshot supersedes the last batch marker, but never discards unacknowledged entries.
        state.put("batchId", batchId); state.put("batch", batch); result.put("batchId", batchId);
        return result;
    }
    static synchronized void ack(Context context, String id) throws Exception {
        JSONObject state = read(context);
        ackState(state, id);
        save(context, state);
    }
    static void ackState(JSONObject state, String id) throws Exception {
        if (!id.equals(state.optString("batchId"))) return;
        JSONObject batch = state.getJSONObject("batch");
        for (String name : new String[] {"materials", "materialReceipts", "activityReceipts"}) {
            JSONObject entries = map(state, name), hashes = batch.getJSONObject(name); Iterator<String> keys = hashes.keys();
            while (keys.hasNext()) { String key = keys.next(); if (entries.has(key) && hashes.getString(key).equals(digest(entries.get(key)))) entries.remove(key); }
        }
        state.remove("batch"); state.remove("batchId");
    }
    static synchronized void notified(Context context, String id, long revision) throws Exception {
        JSONObject state = read(context);
        notifiedState(state, id, revision);
        save(context, state);
    }
    private static boolean dailyReport(String id) { return id.matches("daily-report-20[0-9]{2}-[0-9]{2}-[0-9]{2}"); }
    static void notifiedState(JSONObject state, String id, long revision) throws Exception {
        JSONObject entries = map(state, "notifications"), material = entries.optJSONObject(id);
        // A newer same-day report can arrive while an older alert is being shown.
        // Successful delivery settles that day's alert, but never removes its inbox.
        if (material != null && (dailyReport(id) || material.getLong("revision") == revision)) entries.remove(id);
    }
    static synchronized void releaseNotified(Context context, long code) throws Exception {
        JSONObject state = read(context); state.put("releaseNotified", code); save(context, state);
    }
    static synchronized void cursor(Context context, String cursor) throws Exception {
        JSONObject state = read(context); state.put("cursor", cursor); save(context, state);
    }
    static synchronized void scan(Context context, String token, boolean complete) throws Exception {
        JSONObject state = read(context);
        if (complete) { state.put("changeToken", token); state.put("fullScanAt", System.currentTimeMillis()); state.remove("scanToken"); state.remove("cursor"); }
        else { state.put("scanToken", token); state.remove("cursor"); }
        save(context, state);
    }
}
