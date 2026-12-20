package com.findjob.sixsigmastudy;

import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import org.json.JSONObject;

final class BackgroundDeliveryNotifications {
    static boolean material(Context context, JSONObject material) throws Exception {
        String id = material.getString("id");
        // Drain queued daily alerts silently, leaving downloaded materials readable.
        if (id.matches("daily-(reading|report)-20[0-9]{2}-[0-9]{2}-[0-9]{2}")) return true;
        if (!DailyReminderScheduler.notificationsAllowed(context) || !DailyReminderScheduler.preferences(context).getBoolean("materials", true)) return false;
        return show(context, "material:" + id, "flyview://material?id=" + Uri.encode(id), "学习材料已送达",
            material.getString("title"), "已保存到这台手机，可离线打开");
    }
    static boolean release(Context context, String version) {
        if (!DailyReminderScheduler.notificationsAllowed(context) || !DailyReminderScheduler.preferences(context).getBoolean("updates", true)) return false;
        return show(context, "app-update", "flyview://updates", "FLY view有新版本", "可更新至 " + version, "点击查看更新，安装由你确认");
    }
    private static boolean show(Context context, String tag, String link, String title, String text, String subtext) {
        DailyReminderScheduler.ensureChannel(context);
        Intent open = new Intent(context, MainActivity.class).setAction(Intent.ACTION_VIEW).setData(Uri.parse(link))
            .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent content = PendingIntent.getActivity(context, 0, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        try {
            NotificationManagerCompat.from(context).notify(tag, 1, new NotificationCompat.Builder(context, DailyReminderScheduler.CHANNEL)
                .setSmallIcon(R.drawable.ic_daily_reminder).setContentTitle(title).setContentText(text)
                .setSubText(subtext).setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
                .setCategory(NotificationCompat.CATEGORY_STATUS).setAutoCancel(true).setOnlyAlertOnce(true).setContentIntent(content).build());
            return true;
        } catch (SecurityException revoked) { return false; }
    }
}
