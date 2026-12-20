package com.findjob.sixsigmastudy;

import android.Manifest;
import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;

/** Keep notification preferences and cancel wakeups left by previous app versions. */
final class DailyReminderScheduler {
    static final String CHANNEL = "fly_view_daily_reminders_v1";
    static final String ACTION = "com.findjob.sixsigmastudy.DAILY_REMINDER";
    private static final String PREFS = "fly_view_daily_reminders_v1";
    private static final String[] KINDS = { "article", "report" };
    private DailyReminderScheduler() {}

    static SharedPreferences preferences(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static void ensureChannel(Context context) {
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel channel = new NotificationChannel(CHANNEL, "学习材料与应用更新", NotificationManager.IMPORTANCE_DEFAULT);
            channel.setDescription("新材料和应用版本送达通知。");
            channel.setLockscreenVisibility(NotificationCompat.VISIBILITY_PRIVATE);
            context.getSystemService(NotificationManager.class).createNotificationChannel(channel);
        }
    }

    static boolean notificationsAllowed(Context context) {
        if (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return false;
        if (!NotificationManagerCompat.from(context).areNotificationsEnabled()) return false;
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel channel = context.getSystemService(NotificationManager.class).getNotificationChannel(CHANNEL);
            if (channel != null && channel.getImportance() == NotificationManager.IMPORTANCE_NONE) return false;
        }
        return true;
    }

    static boolean exactAllowed(Context context) {
        AlarmManager manager = context.getSystemService(AlarmManager.class);
        return Build.VERSION.SDK_INT < 31 || manager.canScheduleExactAlarms();
    }

    private static int id(String kind) { return "article".equals(kind) ? 730 : 1630; }

    private static PendingIntent alarmIntent(Context context, String kind, long scheduledAt, int flags) {
        Intent intent = new Intent(context, DailyReminderReceiver.class)
            .setAction(ACTION).setData(Uri.parse("flyview-internal://reminder/" + kind))
            .putExtra("kind", kind).putExtra("scheduledAt", scheduledAt);
        return PendingIntent.getBroadcast(context, id(kind), intent, flags | PendingIntent.FLAG_IMMUTABLE);
    }

    private static void cancel(Context context, String kind) {
        PendingIntent pending = alarmIntent(context, kind, 0, PendingIntent.FLAG_NO_CREATE);
        if (pending != null) {
            context.getSystemService(AlarmManager.class).cancel(pending);
            pending.cancel();
        }
        preferences(context).edit().remove(kind + "Next").apply();
        NotificationManagerCompat.from(context).cancel(id(kind));
    }

    static synchronized void reconcile(Context context, boolean force) {
        ensureChannel(context);
        for (String kind : KINDS) cancel(context, kind);
    }

    static synchronized void receive(Context context, String kind, long scheduledAt) {
        // An alarm already in flight when the app updated must not restart the schedule.
        if (DailyReminderTime.validKind(kind)) cancel(context, kind);
    }
}
