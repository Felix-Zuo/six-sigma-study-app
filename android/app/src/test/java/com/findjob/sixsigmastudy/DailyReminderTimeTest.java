package com.findjob.sixsigmastudy;

import static org.junit.Assert.*;
import java.time.Instant;
import java.util.TimeZone;
import org.junit.Test;

public class DailyReminderTimeTest {
    private static long time(String value) { return Instant.parse(value).toEpochMilli(); }

    @Test public void choosesShanghaiSlotsAroundBothBoundaries() {
        assertEquals(time("2026-12-01T23:30:00Z"), DailyReminderTime.nextAt(time("2026-12-01T23:29:59Z"), "article"));
        assertEquals(time("2026-12-02T23:30:00Z"), DailyReminderTime.nextAt(time("2026-12-01T23:30:00Z"), "article"));
        assertEquals(time("2026-12-02T08:30:00Z"), DailyReminderTime.nextAt(time("2026-12-02T08:29:59Z"), "report"));
        assertEquals(time("2026-12-03T08:30:00Z"), DailyReminderTime.nextAt(time("2026-12-02T08:30:00Z"), "report"));
    }

    @Test public void deviceTimezoneAndDstDoNotShiftBeijingReminder() {
        TimeZone original = TimeZone.getDefault();
        try {
            for (String zone : new String[] { "America/New_York", "UTC", "Pacific/Auckland" }) {
                TimeZone.setDefault(TimeZone.getTimeZone(zone));
                assertEquals(time("2026-03-08T23:30:00Z"), DailyReminderTime.nextAt(time("2026-03-08T10:00:00Z"), "article"));
                assertEquals("2026-12-02", DailyReminderTime.dateAt(time("2026-12-01T23:30:00Z")));
            }
        } finally { TimeZone.setDefault(original); }
    }

    @Test public void rollsMonthYearAndLeapDay() {
        assertEquals(time("2026-12-31T23:30:00Z"), DailyReminderTime.nextAt(time("2026-12-31T23:00:00Z"), "article"));
        assertEquals("flyview://daily?kind=article&date=2027-01-01", DailyReminderTime.link("article", time("2026-12-31T23:30:00Z")));
        assertEquals(time("2028-02-29T08:30:00Z"), DailyReminderTime.nextAt(time("2028-02-28T09:00:00Z"), "report"));
    }

    @Test public void suppressesDuplicateStaleAndPrematureNotifications() {
        long scheduled = time("2026-12-01T23:30:00Z");
        assertTrue(DailyReminderTime.shouldDeliver(scheduled, scheduled, ""));
        assertTrue(DailyReminderTime.shouldDeliver(scheduled, scheduled + 3600000L, "2026-12-01"));
        assertFalse(DailyReminderTime.shouldDeliver(scheduled, scheduled, "2026-12-02"));
        assertFalse(DailyReminderTime.shouldDeliver(scheduled, time("2026-12-02T16:00:00Z"), ""));
        assertFalse(DailyReminderTime.shouldDeliver(scheduled, scheduled - 1, ""));
        assertFalse(DailyReminderTime.shouldDeliver(0, scheduled, ""));
        assertThrows(IllegalArgumentException.class, () -> DailyReminderTime.nextAt(scheduled, "anything"));
        assertThrows(IllegalArgumentException.class, () -> DailyReminderTime.link("anything", scheduled));
    }
}
