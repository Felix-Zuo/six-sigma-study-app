package com.findjob.sixsigmastudy;

import java.text.SimpleDateFormat;
import java.util.Calendar;
import java.util.Locale;
import java.util.TimeZone;

/** Clock rules independent of the phone's timezone and of Android. */
final class DailyReminderTime {
    static final String ZONE = "Asia/Shanghai";
    private DailyReminderTime() {}

    static boolean validKind(String kind) {
        return "article".equals(kind) || "report".equals(kind);
    }

    static long nextAt(long now, String kind) {
        if (!validKind(kind)) throw new IllegalArgumentException("Unknown reminder kind");
        Calendar time = Calendar.getInstance(TimeZone.getTimeZone(ZONE), Locale.ROOT);
        time.setTimeInMillis(now);
        time.set(Calendar.HOUR_OF_DAY, "article".equals(kind) ? 7 : 16);
        time.set(Calendar.MINUTE, 30);
        time.set(Calendar.SECOND, 0);
        time.set(Calendar.MILLISECOND, 0);
        if (time.getTimeInMillis() <= now) time.add(Calendar.DAY_OF_MONTH, 1);
        return time.getTimeInMillis();
    }

    static String dateAt(long timestamp) {
        SimpleDateFormat format = new SimpleDateFormat("yyyy-MM-dd", Locale.ROOT);
        format.setTimeZone(TimeZone.getTimeZone(ZONE));
        return format.format(timestamp);
    }

    static boolean shouldDeliver(long scheduledAt, long now, String lastDate) {
        return scheduledAt > 0 && scheduledAt <= now
            && dateAt(scheduledAt).equals(dateAt(now))
            && !dateAt(scheduledAt).equals(lastDate);
    }

    static String link(String kind, long scheduledAt) {
        if (!validKind(kind)) throw new IllegalArgumentException("Unknown reminder kind");
        return "flyview://daily?kind=" + kind + "&date=" + dateAt(scheduledAt);
    }
}
