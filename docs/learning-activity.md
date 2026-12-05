# Private learning activity for daily reports

This extends the existing reader and FSRS vocabulary store. It does not replace existing learning data or upload source articles, source titles, notes, chat messages, personal journals, question banks, or credentials.

## What is observed

- Dates use `Asia/Shanghai`, independently of the device's configured timezone.
- `reading.contactSeconds` is foreground reader contact time. It pauses when the document is hidden or unfocused, a modal/reading menu covers it, sampling is suspended, or there has been no interaction for 90 seconds. Seconds are deduplicated on each device so concurrent tabs do not multiply time.
- `visibleEnglishWordPositions` counts fully visible English source positions after four continuous sampled seconds. Source positions are deduplicated per day and device. It is **not** unique vocabulary size, completed reading, or comprehension. Source keys stay local.
- `englishArticleCount` and `englishChapterCount` count personal articles and system-book chapters with at least one qualifying English source position. A glance or reading a daily report/plan memo does not count. Personal expressions and memos are excluded from reader collection.
- `reviews.word` and `reviews.phrase` contain persisted FSRS self-rating event counts (`again`, `fuzzy`, `remembered`), not test accuracy or unique learned words. Events before collection was enabled are not reconstructed. Same-session reinforcement does not create another FSRS event.
- `vocabulary` is a dated snapshot of this device's saved-term schedule. Missing, unreadable, or unverifiable storage produces `null`, not a zero-due claim. It is not recalculated by the report service after the snapshot.
- `focusTerms` contains at most six short English headwords/phrases per device, with a self-rating or schedule evidence type and timestamps. No source sentence or private note accompanies them.

The client creates a heartbeat when opened/resumed and once per foreground minute, and uploads pending summary revisions while connected to its existing private space. Reading updates are coalesced; failed uploads stay pending. Closing the app cannot be assumed to flush a final sample or upload successfully.

## Private API

`POST /api/learning-activity` accepts only the version-1 summary whitelist. It uses the existing private-space Bearer authentication and origin checks. The private PostgreSQL database stores each device snapshot. Conditional updates preserve the newer revision when two uploads overlap. Retrying the same version/content is idempotent; differing content under the same revision is rejected. Client-generated random device identifiers prevent different devices replacing one another.

Partition: `learning-activity/daily/YYYY-MM-DD/DEVICE_ID.json`. A separate private device index makes previously observed but missing devices explicit. Per-device/day snapshots are cumulative. The endpoint retains the latest snapshot, **not a historical event log or point-in-time reconstruction**.

`GET /api/learning-activity?date=YYYY-MM-DD` returns:

- `availability: "no-data"` with `totals: null` if no daily snapshot was received.
- `availability: "partial"` whenever snapshots exist; `coverage.complete` is always false. Missing periods, unobserved devices, offline activity, and activity before collection are unknown.
- `devices` with the collection start, day's coverage start, last observation, server receipt time, vocabulary observation, and independent staleness flags. `staleAtCutoff` / `vocabularyStaleAtCutoff` use a 15-minute gap against today's read time or the past day's Shanghai end. This is a freshness warning, not proof of inactivity.
- Device totals, missing-device evidence, and definitions. Totals across devices can overlap; same words in different books can also represent separate saved entries.

A report with a fixed 16:30 cutoff must compare each observation timestamp with its own cutoff. A later cumulative snapshot cannot be silently treated as a 16:30 snapshot. Label it as later evidence or unavailable at that cutoff.

## Read-only reporting bridge

```powershell
node scripts/read-learning-activity.mjs --date 2026-12-02 --config <private-connection.json> --output <private-report.json>
```

Configuration is the existing private `{ "endpoint": "https://fly-view-personal.vercel.app", "token": "..." }` file. Do not put the token itself in command arguments. Omitting `--output` prints the validated report JSON. Failure exits 1 with `availability: "unavailable"`; it must not be converted into zero learning. A successful `no-data` result is also not a no-learning claim. Keep generated reports outside the public repository or inside its ignored `.qa` directory.

Client settings can use `getLocalLearningActivity`, `getLearningActivitySyncStatus`, `subscribeLearningActivitySync`, and `syncLearningActivity`. Sync statuses distinguish no connection, offline, failure, and confirmed sync.

## Verification

```powershell
node scripts/qa-learning-activity.mjs
node scripts/qa-learning-activity-browser.mjs
npm run typecheck
npm run qa:vocab-flashcards
```

Tests cover private API validation/authentication, CAS and retries, multi-device partitioning, missing/stale evidence, Shanghai midnight, private-field exclusions, CLI failure behavior, native IndexedDB, foreground reader sampling, hidden/covered/suspended views, daily memo exclusion, and real FSRS UI persistence. No paid AI call or production upload is used.
