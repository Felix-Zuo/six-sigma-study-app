package com.findjob.sixsigmastudy;

import android.Manifest;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.app.NotificationManagerCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import org.json.JSONObject;

@CapacitorPlugin(name = "NativeDailyReminders", permissions = {
    @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS })
})
public final class NativeDailyRemindersPlugin extends Plugin {
    @Override public void load() { DailyReminderScheduler.reconcile(getContext(), true); }

    @Override protected void handleOnResume() {
        DailyReminderScheduler.reconcile(getContext(), false);
        notifyListeners("reminderStatusChanged", status());
    }

    private JSObject status() {
        SharedPreferences prefs = DailyReminderScheduler.preferences(getContext());
        JSObject value = new JSObject();
        value.put("supported", true);
        value.put("timezone", DailyReminderTime.ZONE);
        value.put("article", prefs.getBoolean("article", true));
        value.put("report", prefs.getBoolean("report", true));
        value.put("materials", prefs.getBoolean("materials", true));
        value.put("updates", prefs.getBoolean("updates", true));
        value.put("backgroundDelivery", true);
        value.put("notificationsAllowed", DailyReminderScheduler.notificationsAllowed(getContext()));
        value.put("permission", Build.VERSION.SDK_INT >= 33 ? getPermissionState("notifications").toString() : "granted");
        value.put("exactAllowed", DailyReminderScheduler.exactAllowed(getContext()));
        value.put("nextArticleAt", prefs.getLong("articleNext", 0) == 0 ? JSONObject.NULL : prefs.getLong("articleNext", 0));
        value.put("nextReportAt", prefs.getLong("reportNext", 0) == 0 ? JSONObject.NULL : prefs.getLong("reportNext", 0));
        return value;
    }

    @PluginMethod public void getStatus(PluginCall call) {
        DailyReminderScheduler.reconcile(getContext(), false);
        call.resolve(status());
    }

    @PluginMethod public void configure(PluginCall call) {
        Object article = call.getData().opt("article");
        Object report = call.getData().opt("report");
        if (!(article instanceof Boolean) || !(report instanceof Boolean)) {
            call.reject("请指定阅读和日报提醒开关。"); return;
        }
        Object materials = call.getData().opt("materials"), updates = call.getData().opt("updates");
        if ((materials != null && !(materials instanceof Boolean)) || (updates != null && !(updates instanceof Boolean))) { call.reject("通知开关无效。"); return; }
        SharedPreferences.Editor editor = DailyReminderScheduler.preferences(getContext()).edit();
        if (materials != null) editor.putBoolean("materials", (Boolean) materials);
        if (updates != null) editor.putBoolean("updates", (Boolean) updates);
        editor.commit();
        DailyReminderScheduler.configure(getContext(), (Boolean) article, (Boolean) report);
        BackgroundSyncScheduler.request(getContext());
        call.resolve(status());
    }

    @PluginMethod public void requestNotificationPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 33) requestPermissionForAlias("notifications", call, "notificationPermissionResult");
        else notificationPermissionResult(call);
    }

    @PermissionCallback private void notificationPermissionResult(PluginCall call) {
        DailyReminderScheduler.reconcile(getContext(), true);
        BackgroundSyncScheduler.request(getContext());
        call.resolve(status());
    }

    @PluginMethod public void openNotificationSettings(PluginCall call) {
        Intent intent = Build.VERSION.SDK_INT >= 26
            ? new Intent(NotificationManagerCompat.from(getContext()).areNotificationsEnabled()
                ? Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS : Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                .putExtra(Settings.EXTRA_APP_PACKAGE, getContext().getPackageName())
                .putExtra(Settings.EXTRA_CHANNEL_ID, DailyReminderScheduler.CHANNEL)
            : new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getContext().getPackageName()));
        openSettings(call, intent);
    }

    @PluginMethod public void openExactAlarmSettings(PluginCall call) {
        if (Build.VERSION.SDK_INT < 31 || DailyReminderScheduler.exactAllowed(getContext())) { call.resolve(status()); return; }
        openSettings(call, new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.parse("package:" + getContext().getPackageName())));
    }

    private void openSettings(PluginCall call, Intent intent) {
        try { getActivity().startActivity(intent); call.resolve(status()); }
        catch (Exception unavailable) { call.reject("无法打开此系统设置，请在手机设置中找到FLY view的通知或闹钟权限。"); }
    }
}
