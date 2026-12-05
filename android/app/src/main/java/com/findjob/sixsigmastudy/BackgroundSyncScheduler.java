package com.findjob.sixsigmastudy;

import android.app.job.JobInfo;
import android.app.job.JobScheduler;
import android.content.ComponentName;
import android.content.Context;

/** Persisted Android jobs, not remote push. Android may defer these during Doze or force-stop. */
final class BackgroundSyncScheduler {
    static final int PERIODIC = 902730;
    static final int IMMEDIATE = 902731;
    static void ensure(Context context) {
        if (!NativeConnectionStore.hasConnection(context)) return;
        JobScheduler scheduler = context.getSystemService(JobScheduler.class);
        if (scheduler.getPendingJob(PERIODIC) == null) {
            scheduler.schedule(builder(context, PERIODIC).setPeriodic(15 * 60_000L, 5 * 60_000L).build());
        }
    }
    static void request(Context context) {
        if (!NativeConnectionStore.hasConnection(context)) return;
        ensure(context);
        JobScheduler scheduler = context.getSystemService(JobScheduler.class);
        // Do not replace an already running/retrying job whenever a new reading second is staged.
        if (scheduler.getPendingJob(IMMEDIATE) == null) scheduler.schedule(builder(context, IMMEDIATE).setMinimumLatency(0).build());
    }
    private static JobInfo.Builder builder(Context context, int id) {
        return new JobInfo.Builder(id, new ComponentName(context, BackgroundSyncJobService.class))
            .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPersisted(true)
            .setBackoffCriteria(30_000, JobInfo.BACKOFF_POLICY_EXPONENTIAL);
    }
    static void clear(Context context) {
        JobScheduler scheduler = context.getSystemService(JobScheduler.class);
        scheduler.cancel(PERIODIC); scheduler.cancel(IMMEDIATE);
        BackgroundSyncStore.clear(context);
        NativePushPolicy.clear(context);
        androidx.core.app.NotificationManagerCompat.from(context).cancelAll();
    }
}
