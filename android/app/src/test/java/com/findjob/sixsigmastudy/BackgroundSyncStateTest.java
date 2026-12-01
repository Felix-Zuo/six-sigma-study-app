package com.findjob.sixsigmastudy;

import static org.junit.Assert.*;
import org.junit.Test;
import org.json.JSONArray;
import org.json.JSONObject;
import java.time.Instant;

public class BackgroundSyncStateTest {
    private JSONObject material(String id, int revision) throws Exception {
        return new JSONObject().put("id", id).put("revision", revision).put("title", "QA only")
            .put("textEn", "A local fixture.").put("textZh", "测试资料。").put("terms", new JSONArray());
    }
    private JSONObject entry(int revision, int base) throws Exception { return new JSONObject().put("material", material("qa-material", revision)).put("baseRevision", base); }
    private JSONObject activity(int revision) throws Exception {
        return new JSONObject().put("deviceId", "qa-device-0001").put("day", "2026-12-02").put("schemaVersion", 1).put("timeZone", "Asia/Shanghai")
            .put("revision", revision).put("reading", new JSONObject()).put("reviews", new JSONObject());
    }
    @Test public void lateReceiptDoesNotEraseNewOfflineEditsAndAdvancesConfirmedBase() throws Exception {
        JSONObject state = new JSONObject(), sent = entry(1, 0);
        BackgroundSyncStore.stageState(state, new JSONArray().put(entry(3, 0)), new JSONArray(), new JSONArray());
        BackgroundSyncStore.materialReceiptState(state, sent, material("qa-material", 1), false);
        JSONObject pending = state.getJSONObject("outMaterials").getJSONObject("qa-material");
        assertEquals(3, pending.getJSONObject("material").getInt("revision")); assertEquals(1, pending.getInt("baseRevision"));
        // The JS stage can lag behind the native acknowledgement without reverting the CAS base.
        BackgroundSyncStore.stageState(state, new JSONArray().put(entry(3, 0)), new JSONArray(), new JSONArray());
        assertEquals(1, state.getJSONObject("outMaterials").getJSONObject("qa-material").getInt("baseRevision"));
        assertEquals(1, state.getJSONObject("materialReceipts").length());
    }
    @Test public void conflictsStayPausedUntilResolutionAndNeverBecomeSuccessReceipts() throws Exception {
        JSONObject state = new JSONObject();
        BackgroundSyncStore.stageState(state, new JSONArray().put(entry(2, 0)), new JSONArray(), new JSONArray());
        BackgroundSyncStore.materialReceiptState(state, entry(2, 0), material("qa-material", 5), true);
        BackgroundSyncStore.stageState(state, new JSONArray().put(entry(2, 0)), new JSONArray(), new JSONArray());
        assertTrue(state.getJSONObject("outMaterials").getJSONObject("qa-material").getBoolean("blocked"));
        assertEquals(0, BackgroundSyncStore.map(state, "materialReceipts").length());
        BackgroundSyncStore.stageState(state, new JSONArray().put(entry(6, 5)), new JSONArray(), new JSONArray());
        assertFalse(state.getJSONObject("outMaterials").getJSONObject("qa-material").optBoolean("blocked"));
    }
    @Test public void activityReceiptPreservesAConcurrentNewSnapshot() throws Exception {
        JSONObject state = new JSONObject();
        BackgroundSyncStore.stageState(state, new JSONArray(), new JSONArray().put(activity(4)), new JSONArray());
        BackgroundSyncStore.activityReceiptState(state, activity(3));
        assertEquals(4, state.getJSONObject("outActivities").getJSONObject("qa-device-0001/2026-12-02").getInt("revision"));
        BackgroundSyncStore.activityReceiptState(state, activity(4));
        assertEquals(0, state.getJSONObject("outActivities").length());
    }
    @Test public void inboxAcknowledgementKeepsNewRevisionsAndNewItems() throws Exception {
        JSONObject state = new JSONObject();
        BackgroundSyncStore.acceptRemoteState(state, material("qa-a", 1), true);
        JSONObject inbox = BackgroundSyncStore.inboxState(state);
        BackgroundSyncStore.acceptRemoteState(state, material("qa-a", 2), true);
        BackgroundSyncStore.acceptRemoteState(state, material("qa-b", 1), true);
        BackgroundSyncStore.ackState(state, inbox.getString("batchId"));
        assertEquals(2, state.getJSONObject("materials").length());
        JSONObject next = BackgroundSyncStore.inboxState(state);
        BackgroundSyncStore.ackState(state, inbox.getString("batchId"));
        assertEquals(2, state.getJSONObject("materials").length());
        BackgroundSyncStore.ackState(state, next.getString("batchId"));
        assertEquals(0, state.getJSONObject("materials").length());
    }
    @Test public void sameRevisionCardEnrichmentSurvivesAnEarlierInboxAck() throws Exception {
        JSONObject state = new JSONObject(), original = material("qa-a", 1);
        BackgroundSyncStore.acceptRemoteState(state, original, true);
        String batch = BackgroundSyncStore.inboxState(state).getString("batchId");
        JSONObject enriched = new JSONObject(original.toString()); enriched.put("terms", new JSONArray().put(new JSONObject().put("term", "local fixture").put("contextMeaning", "测试表达")));
        BackgroundSyncStore.acceptRemoteState(state, enriched, true);
        BackgroundSyncStore.ackState(state, batch);
        assertEquals(1, state.getJSONObject("materials").getJSONObject("qa-a").getJSONArray("terms").length());
    }
    @Test public void knownHistoryIsNotAnnouncedAndTombstonesCancelPendingNotifications() throws Exception {
        JSONObject state = new JSONObject();
        BackgroundSyncStore.stageState(state, new JSONArray(), new JSONArray(), new JSONArray().put(new JSONObject().put("id", "qa-a").put("revision", 1)));
        BackgroundSyncStore.acceptRemoteState(state, material("qa-a", 1), true);
        assertEquals(0, BackgroundSyncStore.map(state, "notifications").length());
        BackgroundSyncStore.acceptRemoteState(state, material("qa-a", 2), true);
        assertEquals(1, state.getJSONObject("notifications").length());
        BackgroundSyncStore.acceptRemoteState(state, material("qa-a", 3).put("deletedAt", "2026-12-02T01:00:00Z"), true);
        assertEquals(0, state.getJSONObject("notifications").length());
    }
    @Test public void shanghaiDueTimeDoesNotFollowDeviceTimezone() {
        assertFalse(BackgroundSyncRules.due(Instant.parse("2026-12-01T23:29:59Z").toEpochMilli(), "article"));
        assertTrue(BackgroundSyncRules.due(Instant.parse("2026-12-01T23:30:00Z").toEpochMilli(), "article"));
        assertFalse(BackgroundSyncRules.due(Instant.parse("2026-12-02T08:29:59Z").toEpochMilli(), "report"));
        assertTrue(BackgroundSyncRules.due(Instant.parse("2026-12-02T08:30:00Z").toEpochMilli(), "report"));
    }
    @Test public void credentialsAndRequestPathsStayOnTrustedOrigin() throws Exception {
        BackgroundSyncRules.path("/api/materials?cursor=abc");
        for (String bad : new String[]{"//attacker.invalid/api/materials", "/api/materials#leak", "https://attacker.invalid/api/materials"}) {
            try { BackgroundSyncRules.path(bad); fail("accepted untrusted path"); } catch (Exception expected) { }
        }
        try { BackgroundSyncRules.connection(new JSONObject().put("endpoint", "https://attacker.invalid").put("token", "test-token-123456789")); fail(); } catch (IllegalArgumentException expected) { }
    }
    @Test public void receiptMustMatchAllUserContentWhileAllowingLegacyCardEnrichment() throws Exception {
        JSONObject sent = material("qa-a", 1).put("terms", new JSONArray().put(new JSONObject().put("term", "fixture")));
        JSONObject remote = new JSONObject(sent.toString()); remote.getJSONArray("terms").getJSONObject(0).put("contextMeaning", "测试");
        assertTrue(BackgroundSyncRules.materialReceiptMatches(sent, remote));
        remote.put("textEn", "Unrelated content"); assertFalse(BackgroundSyncRules.materialReceiptMatches(sent, remote));
        remote.put("textEn", sent.getString("textEn")); sent.getJSONArray("terms").getJSONObject(0).put("contextMeaning", "");
        assertFalse(BackgroundSyncRules.materialReceiptMatches(sent, remote));
    }
}
