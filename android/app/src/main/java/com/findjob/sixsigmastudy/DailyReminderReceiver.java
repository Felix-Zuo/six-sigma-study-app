package com.findjob.sixsigmastudy;

import android.app.AlarmManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

public final class DailyReminderReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context context, Intent intent) {
        if (intent == null) return;
        String action = intent.getAction();
        if (DailyReminderScheduler.ACTION.equals(action)) {
            DailyReminderScheduler.receive(context, intent.getStringExtra("kind"), intent.getLongExtra("scheduledAt", 0));
        } else if (Intent.ACTION_BOOT_COMPLETED.equals(action)
            || Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)
            || Intent.ACTION_TIME_CHANGED.equals(action)
            || Intent.ACTION_TIMEZONE_CHANGED.equals(action)
            || AlarmManager.ACTION_SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED.equals(action)) {
            DailyReminderScheduler.reconcile(context, true);
            BackgroundSyncScheduler.request(context);
        }
    }
}
