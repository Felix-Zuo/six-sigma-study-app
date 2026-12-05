package com.findjob.sixsigmastudy;

import static org.junit.Assert.*;
import org.junit.Test;
import org.json.JSONObject;

public class NativePushPolicyTest {
    private static final String ID = "a".repeat(64);
    @Test public void registrationAcceptsOnlyOpaqueServerIdentity() throws Exception {
        assertEquals(ID, NativePushPolicy.registeredState(ID).getString("subscriptionId"));
        for (String value : new String[]{"", "a".repeat(63), "A".repeat(64), "https://example.invalid", "a".repeat(64) + "\n"}) {
            try { NativePushPolicy.registeredState(value); fail("Invalid subscription accepted"); } catch (IllegalArgumentException expected) { }
        }
    }
    @Test public void unchangedPolicyRefreshesBeforeServerThirtyMinuteExpiry() throws Exception {
        JSONObject state = NativePushPolicy.registeredState(ID), policy = NativePushPolicy.policy(true, true, true);
        long first = 1_000_000;
        assertTrue(NativePushPolicy.shouldRefresh(state, policy, first));
        assertTrue(NativePushPolicy.acceptReceipt(state, ID, policy, first));
        assertFalse(NativePushPolicy.shouldRefresh(state, policy, first + NativePushPolicy.REFRESH_MS - 1));
        assertTrue(NativePushPolicy.shouldRefresh(state, policy, first + NativePushPolicy.REFRESH_MS));
        assertTrue(NativePushPolicy.REFRESH_MS < 30 * 60_000L);
    }
    @Test public void permissionAndEitherSwitchRefreshImmediately() throws Exception {
        JSONObject state = NativePushPolicy.registeredState(ID), original = NativePushPolicy.policy(true, true, true);
        NativePushPolicy.acceptReceipt(state, ID, original, 100_000);
        for (JSONObject policy : new JSONObject[]{NativePushPolicy.policy(false, true, true), NativePushPolicy.policy(true, false, true), NativePushPolicy.policy(true, true, false)})
            assertTrue(NativePushPolicy.shouldRefresh(state, policy, 100_001));
    }
    @Test public void oldSubscriptionReceiptCannotAcknowledgeNewRegistration() throws Exception {
        JSONObject state = NativePushPolicy.registeredState("b".repeat(64));
        assertFalse(NativePushPolicy.acceptReceipt(state, ID, NativePushPolicy.policy(true, true, true), 100_000));
        assertEquals(0, state.getLong("reportedAt"));
        assertTrue(NativePushPolicy.shouldRefresh(state, NativePushPolicy.policy(true, true, true), 100_001));
    }
    @Test public void clockRollbackRetriesAndNoRegistrationDoesNothing() throws Exception {
        JSONObject state = NativePushPolicy.registeredState(ID), policy = NativePushPolicy.policy(true, false, true);
        NativePushPolicy.acceptReceipt(state, ID, policy, 100_000);
        assertTrue(NativePushPolicy.shouldRefresh(state, policy, 90_000));
        assertFalse(NativePushPolicy.shouldRefresh(new JSONObject(), policy, 110_000));
    }
    @Test public void payloadContainsOnlySubscriptionAndThreeBooleans() throws Exception {
        JSONObject body = NativePushPolicy.payload(NativePushPolicy.registeredState(ID), NativePushPolicy.policy(true, false, false));
        assertEquals(3, body.length()); assertEquals("native-policy", body.getString("action")); assertEquals(ID, body.getString("subscriptionId"));
        JSONObject policy = body.getJSONObject("nativeDaily"); assertEquals(3, policy.length());
        assertTrue(policy.getBoolean("article")); assertFalse(policy.getBoolean("report")); assertFalse(policy.getBoolean("notificationsAllowed"));
        assertFalse(body.has("token")); assertFalse(body.has("deviceId"));
    }
}
