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

/** Shanghai-time wakeups enqueue network checks; only confirmed delivery may notify. */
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
            NotificationChannel channel = new NotificationChannel(CHANNEL, "每日阅读与日报提醒", NotificationManager.IMPORTANCE_DEFAULT);
            channel.setDescription("晨读、日报、新材料和应用版本送达通知。");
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

    private static void schedule(Context context, String kind, long now) {
        long when = DailyReminderTime.nextAt(now, kind);
        AlarmManager manager = context.getSystemService(AlarmManager.class);
        PendingIntent pending = alarmIntent(context, kind, when, PendingIntent.FLAG_UPDATE_CURRENT);
        boolean exact = exactAllowed(context);
        try {
            if (exact) manager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, when, pending);
            else manager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, when, pending);
        } catch (SecurityException revokedDuringSchedule) {
            // Permission may change between checking it and scheduling the alarm.
            exact = false;
            manager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, when, pending);
        }
        preferences(context).edit().putLong(kind + "Next", when).putBoolean(kind + "Exact", exact).apply();
    }

    static synchronized void reconcile(Context context, boolean force) {
        ensureChannel(context);
        SharedPreferences prefs = preferences(context);
        boolean connected = NativeConnectionStore.hasConnection(context);
        boolean exact = exactAllowed(context);
        for (String kind : KINDS) {
            if (!connected) {
                cancel(context, kind);
            } else if (force || prefs.getLong(kind + "Next", 0) == 0
                || prefs.getBoolean(kind + "Exact", false) != exact
                || alarmIntent(context, kind, 0, PendingIntent.FLAG_NO_CREATE) == null) {
                schedule(context, kind, System.currentTimeMillis());
            }
        }
    }

    static synchronized void configure(Context context, boolean article, boolean report) {
        // Keep the opt-in even if Android permission is currently denied, so the UI can explain it.
        preferences(context).edit().putBoolean("article", article).putBoolean("report", report).commit();
        reconcile(context, false);
    }

    static synchronized void receive(Context context, String kind, long scheduledAt) {
        if (!DailyReminderTime.validKind(kind) || !NativeConnectionStore.hasConnection(context)) return;
        BackgroundSyncScheduler.request(context);
        schedule(context, kind, System.currentTimeMillis());
    }
}
