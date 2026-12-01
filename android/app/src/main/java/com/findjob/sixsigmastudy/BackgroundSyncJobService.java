package com.findjob.sixsigmastudy;

import android.app.job.JobParameters;
import android.app.job.JobService;
import android.os.Handler;
import android.os.Looper;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

public final class BackgroundSyncJobService extends JobService {
    private static final AtomicBoolean running = new AtomicBoolean();
    private final Map<Integer, BackgroundSyncEngine> engines = new ConcurrentHashMap<>();
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    @Override public boolean onStartJob(JobParameters parameters) {
        if (!running.compareAndSet(false, true)) return false;
        BackgroundSyncEngine engine = new BackgroundSyncEngine(this); engines.put(parameters.getJobId(), engine);
        executor.execute(() -> {
            boolean retry;
            try { retry = engine.run(); } catch (Exception failure) { retry = NativeConnectionStore.hasConnection(this); }
            finally { running.set(false); }
            final boolean reschedule = retry;
            new Handler(Looper.getMainLooper()).post(() -> { if (engines.remove(parameters.getJobId(), engine)) jobFinished(parameters, reschedule); });
        });
        return true;
    }
    @Override public boolean onStopJob(JobParameters parameters) {
        BackgroundSyncEngine engine = engines.remove(parameters.getJobId()); if (engine != null) engine.stop();
        return NativeConnectionStore.hasConnection(this);
    }
    @Override public void onDestroy() { for (BackgroundSyncEngine engine : engines.values()) engine.stop(); engines.clear(); executor.shutdownNow(); super.onDestroy(); }
}
