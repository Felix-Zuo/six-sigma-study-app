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
        if (!DailyReminderScheduler.notificationsAllowed(context)) return false;
        String id = material.getString("id"), dailyKind = null;
        if (id.matches("daily-reading-20[0-9]{2}-[0-9]{2}-[0-9]{2}")) dailyKind = "article";
        else if (id.matches("daily-report-20[0-9]{2}-[0-9]{2}-[0-9]{2}")) dailyKind = "report";
        String link = "flyview://material?id=" + Uri.encode(id);
        if (dailyKind != null) {
            if (!DailyReminderScheduler.preferences(context).getBoolean(dailyKind, true)) return false;
            String date = id.substring(id.length() - 10);
            // Old daily items stay readable, without a misleading notification for today's slot.
            if (!DailyReminderTime.dateAt(System.currentTimeMillis()).equals(date)) return true;
            link = "flyview://daily?kind=" + dailyKind + "&date=" + date;
        }
        if (dailyKind == null && !DailyReminderScheduler.preferences(context).getBoolean("materials", true)) return false;
        return show(context, "material:" + id, link, dailyKind == null ? "学习材料已送达" : "article".equals(dailyKind) ? "今日晨读已送达" : "今日日报已送达",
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
