package com.findjob.sixsigmastudy;

import java.net.URI;
import java.util.Calendar;
import java.util.TimeZone;
import org.json.JSONObject;
import org.json.JSONArray;

final class BackgroundSyncRules {
    static final String ENDPOINT = "https://fly-view-personal.vercel.app";
    static void id(String id) { if (id == null || !id.matches("[A-Za-z0-9][A-Za-z0-9._-]{0,179}")) throw new IllegalArgumentException("Invalid material ID"); }
    static void connection(JSONObject saved) throws Exception {
        if (saved == null || !ENDPOINT.equals(saved.optString("endpoint"))) throw new IllegalArgumentException("Untrusted endpoint");
        String token = saved.getString("token"); if (token.length() < 16 || token.length() > 4096 || token.matches("(?s).*\\s.*")) throw new IllegalArgumentException("Invalid connection");
    }
    static void path(String path) throws Exception {
        URI uri = new URI(ENDPOINT + path);
        if (!path.startsWith("/api/") || path.startsWith("//") || !"https".equals(uri.getScheme()) || !"fly-view-personal.vercel.app".equals(uri.getHost())
            || uri.getUserInfo() != null || uri.getFragment() != null || uri.getPort() != -1) throw new IllegalArgumentException("Untrusted path");
    }
    static void material(JSONObject value) throws Exception {
        id(value.getString("id"));
        if (value.getLong("revision") < 1 || !(value.opt("title") instanceof String) || value.getString("title").length() > 500
            || !(value.opt("textEn") instanceof String) || !(value.opt("textZh") instanceof String) || value.optJSONArray("terms") == null) throw new IllegalArgumentException("Invalid material");
    }
    static void activity(JSONObject value) throws Exception {
        if (value.getInt("schemaVersion") != 1 || value.getLong("revision") < 1 || !value.getString("deviceId").matches("[A-Za-z0-9_-]{8,100}")
            || !value.getString("day").matches("20[0-9]{2}-[0-9]{2}-[0-9]{2}") || !"Asia/Shanghai".equals(value.getString("timeZone"))
            || value.optJSONObject("reading") == null || value.optJSONObject("reviews") == null) throw new IllegalArgumentException("Invalid activity");
    }
    static boolean materialReceiptMatches(JSONObject sent, JSONObject remote) throws Exception {
        JSONObject projected = new JSONObject(remote.toString());
        // An upload queued by an earlier release may omit a shelf preserved by the server.
        if (!sent.has("shelf")) projected.remove("shelf");
        JSONArray localTerms = sent.getJSONArray("terms"), remoteTerms = projected.getJSONArray("terms");
        if (localTerms.length() != remoteTerms.length()) return false;
        for (int i = 0; i < localTerms.length(); i++) {
            for (String field : new String[] {"sourceSentence", "contextMeaning", "usageTip", "exampleZh"}) {
                if (!localTerms.getJSONObject(i).has(field)) remoteTerms.getJSONObject(i).remove(field);
            }
        }
        return sameJson(sent, projected);
    }
    private static boolean sameJson(Object a, Object b) throws Exception {
        if (a instanceof JSONObject && b instanceof JSONObject) {
            JSONObject left = (JSONObject) a, right = (JSONObject) b;
            if (left.length() != right.length()) return false;
            java.util.Iterator<String> keys = left.keys();
            while (keys.hasNext()) { String key = keys.next(); if (!right.has(key) || !sameJson(left.get(key), right.get(key))) return false; }
            return true;
        }
        if (a instanceof JSONArray && b instanceof JSONArray) {
            JSONArray left = (JSONArray) a, right = (JSONArray) b;
            if (left.length() != right.length()) return false;
            for (int i = 0; i < left.length(); i++) if (!sameJson(left.get(i), right.get(i))) return false;
            return true;
        }
        return a.equals(b);
    }
    static boolean due(long now, String kind) {
        Calendar local = Calendar.getInstance(TimeZone.getTimeZone("Asia/Shanghai")); local.setTimeInMillis(now);
        return local.get(Calendar.HOUR_OF_DAY) * 60 + local.get(Calendar.MINUTE) >= ("article".equals(kind) ? 450 : 990);
    }
}
