# Android automatic delivery

The Android shell uses `JobScheduler`, with a persisted network-constrained job every 15 minutes and a separate immediate/retry job. Existing Shanghai alarms enqueue checks at 07:30 and 16:30. No foreground WebView, desktop process, language model, FCM key, or new long-lived credential is required.

This is periodic native synchronization, not vendor remote push. Android can delay jobs during Doze, battery restrictions, quota exhaustion, or force-stop. Closing/swiping the UI does not remove the scheduled jobs in ordinary Android behavior; manufacturer restrictions can still interfere. Reopening restores scheduling. No promise of exact notification delivery is made even when exact-alarm permission is granted.

## Data flow

1. After IndexedDB commits, the frontend stages the complete pending material/statistics queues through `stageNativeBackgroundSync`. Initial known material IDs suppress announcements for the old library.
2. Queues, inbox, receipts, pagination progress, and notification deduplication are committed with Android `AtomicFile` under the app's backup-excluded private directory. The bound is 20 MiB. Failure does not remove the IndexedDB source.
3. The worker uploads statistics before requesting the day's report. Material writes retain `baseRevision` CAS semantics; conflicting entries pause. Receipts clear only the matching queued revision. Confirmed older uploads advance the base for newer offline edits without discarding those edits.
4. Due daily IDs are fetched directly. A missing report can be requested after Shanghai 16:30, only after the native statistics outbox is empty. The authenticated server rejects other dates and respects tombstones. A due report records missing device evidence explicitly, distinguishes a confirmed zero for the observed interval, and refreshes service-authored reports when later activity arrives.
5. All other private materials are pulled using ordinary released-content pagination. A matching `/api/materials?changeToken=1` marker skips a previously completed scan for at most 24 hours. Incomplete scans keep a cursor; a changed marker restarts scanning. Older services fall back to full pagination.
6. Content notifications are posted only after the material is received from the authenticated service and the native inbox is durably saved. Permission denial does not stop synchronization. The UI imports inbox data into IndexedDB before following notification links, so already delivered content can open offline.
7. `readNativeBackgroundInbox` yields a batch UUID and arrays of materials/material receipts/activity receipts. Validate and persist the whole batch before `ackNativeBackgroundInbox`. Acknowledgement removes only entries with the same snapshot hash; concurrent newer arrivals survive.
8. `/api/release` is checked for a code newer than both the installed version and the last announced code. Notification opens the update center; APK verification and user-confirmed installation remain the existing updater's responsibility.

The existing AES-GCM/Android Keystore connection format is preserved. Each request and each result commit checks that the connection still matches. Re-pairing a different connection cancels jobs and clears native queues/cache. Disconnect also removes credentials and posted notifications. Neither operation deletes the user's IndexedDB library or learning records.

## Bridge and links

`apps/reader/src/lib/nativeBackgroundSync.ts` exports the stage/read/ack/request/listen functions, `supportsNativeBackgroundSync`, and strict `parseBackgroundDeliveryLink`.

- `flyview://daily?kind=article|report&date=YYYY-MM-DD`: existing daily route.
- `flyview://material?id=...`: open the delivered private material after draining the inbox.
- `flyview://updates`: open the update center.
- `openNativePushSetup(url)`: opens the separate one-time-ticket browser flow. Only HTTPS `fly-view-personal.vercel.app/push.html`, default/443 port, no userinfo/query, and a nonempty bounded fragment are accepted. This does not claim the browser push channel is registered or delivered.

Notification permission is requested only through an explicit settings action. New preferences default to enabled; existing explicit opt-outs remain. Delivery and update notifications share the private-lockscreen channel. Turning notifications off leaves synchronization running.

## Verification

- `node scripts/qa-native-background-sync.mjs`: route validation, old-shell/browser fallback, receipt-only inbox and invalid batch handling, trusted one-time setup URLs; no network.
- `node scripts/qa-daily-reminders.mjs`: calendar links and permission gating.
- `node scripts/qa-daily-report-on-demand.mjs`: authenticated automatic report, missing and zero activity evidence, tombstones, real evidence, late snapshots, CAS races, and write/read failures using isolated memory stores.
- `:app:compileDebugUnitTestJavaWithJavac`: main native code and tests compile.
- JUnit `BackgroundSyncStateTest` and `DailyReminderTimeTest`: revision/receipt races, conflict preservation, acknowledgement races, same-revision card enrichment, history deduplication, tombstones, trusted origin and Shanghai due times.

The December 2 development environment had no connected ADB device. Native filesystem recovery, real JobScheduler execution after swipe/reboot, OEM power restrictions, notification permission UX, and installed-device deep-link behavior require device verification. No production learning writes or APK release were used for these tests.

Official Android references: [JobInfo.Builder](https://developer.android.com/reference/android/app/job/JobInfo.Builder), [JobScheduler](https://developer.android.com/reference/android/app/job/JobScheduler), [alarm scheduling](https://developer.android.com/develop/background-work/services/alarms).
