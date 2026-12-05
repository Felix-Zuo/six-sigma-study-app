package com.findjob.sixsigmastudy;

import android.os.Handler;
import android.os.Looper;
import android.content.Intent;
import android.net.Uri;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.lang.ref.WeakReference;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONObject;

@CapacitorPlugin(name = "NativeBackgroundSync")
public final class NativeBackgroundSyncPlugin extends Plugin {
    private static WeakReference<NativeBackgroundSyncPlugin> instance = new WeakReference<>(null);
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    @Override public void load() { instance = new WeakReference<>(this); BackgroundSyncScheduler.ensure(getContext()); }
    @Override protected void handleOnResume() { BackgroundSyncScheduler.request(getContext()); changed(); }
    static void changed() {
        new Handler(Looper.getMainLooper()).post(() -> {
            NativeBackgroundSyncPlugin plugin = instance.get();
            if (plugin != null) { JSObject status = new JSObject(); status.put("at", System.currentTimeMillis()); plugin.notifyListeners("backgroundSyncChanged", status); }
        });
    }
    @PluginMethod public void stage(PluginCall call) {
        executor.execute(() -> {
            try {
                JSONArray materials = call.getData().getJSONArray("materials"), activities = call.getData().getJSONArray("activities"), known = call.getData().getJSONArray("knownMaterials");
                if (materials.length() > 2000 || activities.length() > 366 || known.length() > 10000 || call.getData().toString().length() > 16_000_000) throw new IllegalArgumentException();
                synchronized (NativeConnectionStore.LOCK) {
                    JSONObject connection = NativeConnectionStore.read(getContext()); BackgroundSyncRules.connection(connection);
                    BackgroundSyncStore.stage(getContext(), materials, activities, known);
                }
                BackgroundSyncScheduler.request(getContext()); call.resolve();
            } catch (Exception failure) { call.reject("后台待发送队列未保存，本机原记录仍保留，请重新打开应用重试。"); }
        });
    }
    @PluginMethod public void readInbox(PluginCall call) {
        executor.execute(() -> {
            try { synchronized (NativeConnectionStore.LOCK) { call.resolve(JSObject.fromJSONObject(BackgroundSyncStore.inbox(getContext()))); } }
            catch (Exception failure) { call.reject("后台接收内容暂时无法读取，请重试。"); }
        });
    }
    @PluginMethod public void ackInbox(PluginCall call) {
        executor.execute(() -> {
            try {
                String id = call.getString("batchId", ""); if (!id.matches("[a-f0-9-]{36}")) throw new IllegalArgumentException();
                synchronized (NativeConnectionStore.LOCK) { BackgroundSyncStore.ack(getContext(), id); }
                call.resolve();
            } catch (Exception failure) { call.reject("后台接收确认未保存，将在下次打开时重试。"); }
        });
    }
    @PluginMethod public void requestSync(PluginCall call) { BackgroundSyncScheduler.request(getContext()); call.resolve(); }
    @PluginMethod public void registerPushSubscription(PluginCall call) {
        executor.execute(() -> {
            try {
                synchronized (NativeConnectionStore.LOCK) {
                    BackgroundSyncRules.connection(NativeConnectionStore.read(getContext()));
                    NativePushPolicy.register(getContext(), call.getString("subscriptionId", ""));
                }
                BackgroundSyncScheduler.request(getContext()); call.resolve();
            } catch (Exception failure) { call.reject("通知登记尚未保存，请重新开启云端通知；原有学习内容仍保留。"); }
        });
    }
    @PluginMethod public void openPushSetup(PluginCall call) {
        try {
            String address = call.getString("url", "");
            java.net.URI uri = new java.net.URI(address);
            if (address.length() > 8192 || !"https".equals(uri.getScheme()) || !"fly-view-personal.vercel.app".equals(uri.getHost())
                || (uri.getPort() != -1 && uri.getPort() != 443) || uri.getUserInfo() != null || uri.getQuery() != null
                || !"/push.html".equals(uri.getPath()) || uri.getFragment() == null || uri.getFragment().isEmpty()) throw new IllegalArgumentException();
            Intent browser = new Intent(Intent.ACTION_VIEW, Uri.parse(address)).addCategory(Intent.CATEGORY_BROWSABLE);
            getActivity().startActivity(browser);
            JSObject result = new JSObject(); result.put("opened", true); call.resolve(result);
        } catch (Exception unavailable) { call.reject("暂时无法打开推送设置，请重试。"); }
    }
    @Override protected void handleOnDestroy() { if (instance.get() == this) instance.clear(); executor.shutdown(); }
}
