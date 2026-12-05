# Changelog

## [0.12.1-beta.0] - 2026-12-03

- Preserve the exact selected occurrence after changing the reading language and immediately returning from review.
- Automatically resend locally stored device snapshots for confirmed gaps in the migrated learning history.
- Move personal learning, scheduled materials and delivery records to Neon PostgreSQL, with encrypted backups and a verified restore procedure.

## [0.12.0-beta.0] - 2026-12-03

- Introduced a warm editorial palette, four coordinated print illustrations, a dated cover spread and tactile study feedback.
- Circle a passage or draw beneath words, expand to a sentence or paragraph, and save a quoted favorite that links to the original text.
- Draw and tap continuous phrase marks across spaces and line breaks. Saved passages remain marked across reading sessions.
- Add selected words or phrases directly to the vocabulary book. Reopening a word retrieves its saved AI meaning with the source context.
- Import UTF-8 text and Markdown or paste an article, attach its whole translation and open it immediately.
- Inspect translation provenance, revise a contextual meaning and compare on-demand explanations without silently aligning an entire translation to selected words.
- Pause, resume or correct daily active recall. Confirmed ratings use the existing spaced-review scheduler and retain the card’s reading source.

## [0.11.0-beta.0] - 2026-12-02

- Browse saved morning editions from their illustrated covers and return to the latest reading position.
- File personal materials by shelf and topic, with global search and direct access to contents.
- Open article sections and textbook chapters from the contents panel. Personal reading positions track the passage within a page.
- Keep the bottom navigation steady during page changes and retain in-flight study conversations across tabs.

## [0.10.1-beta.0] - 2026-12-02

- Updated report settings to explain missing records and automatic catch-up. Report revisions refresh silently after the first notification.
- The browser notification enrollment page now starts independently of the reader’s offline library.

## [0.10.0-beta.0] - 2026-12-02

- Reworked the launcher, reading home, material library, reader and settings under the FLY view identity.
- Added automatic background delivery, queued uploads, offline opening and content-ready notifications on Android.
- Added scheduled private delivery at 07:30 and 16:30 Shanghai time. Article phrases open contextual study cards. The afternoon report distinguishes missing data from observed activity and updates when records arrive.

## [0.9.2-beta.0] - 2026-12-02

- Added dated morning readings, afternoon reports and a personal learning plan to the home screen.
- Added opt-in Android reminders on Shanghai time with links to each day's material.
- Added private daily summaries for reading exposure and vocabulary review, including sync coverage for interpreting missing activity.

## [0.9.1-beta.0] - 2026-11-21

- Tap an underlined expression in a personal lesson to read its meaning in that sentence, see when to use it and practise with a second bilingual example. Saved expressions retain this guidance in vocabulary review.
- Browse personal materials by learning goal and topic, or search for a phrase and its Chinese meaning. System textbooks have a dedicated tab.
- Chat collection and private sync now preserve sentence-specific expression cards, including during updates from older clients.

## [0.9.0-beta.0] - 2026-11-16

- Added personal articles, expressions and memos collected directly from the study chat or desktop publishing bridge, with existing bilingual reader and vocabulary integration.
- Added explicit learning memory, persistent chat history, private authenticated material synchronization, conflict preservation, complete local backup/restore and native Android file export.
- Rebuilt mobile home, navigation, collection, chat and reading controls with Radix dialogs, reduced-motion-aware transitions and a consistent visual system.
- Added signed APK update checks, authenticated streaming download, SHA-256/size/signer/version verification and Android installation handoff.
- Fixed cross-sentence correction reuse, silent persistence failures, single-language material loading, unsaved editor back handling and stale cache identities.
- Updated vulnerable dependencies within their compatible release lines; added API, synchronization, storage, AI and updater regression coverage.

All notable user-facing changes to Fly View (飞阅) are recorded here. The project follows patch-by-patch beta releases; detailed verification evidence remains in `PROJECT_STATE.md` and `docs/08-release-verification.md`.

## [0.8.15-beta.0] - 2026-07-17

### Changed

- Rebuilt vocabulary review as a compact, headerless mobile session with the recall prompt, one short bilingual example, and fixed memory controls in the first viewport; morphology, source, and AI details remain progressively disclosed.
- Increased the default daily plan from 8 to 20 words, added 10/20/30/40-word goal choices, and migrated persisted eight-word plans without losing streak or completion data.
- Made dictionary meaning the only answer source while combining overlapping valid senses into one choice and rejecting distractors that share a correct target sense.

### Fixed

- Corrected the reported `transit` ambiguity so only one option contains its valid transport/passage senses.
- Repaired flattened table examples and exact cell-aligned translations, including the `manner` example, instead of proportionally pairing unrelated English and Chinese blocks.
- Accepted one-to-six-word lemmas from AI context supplements, so phrases such as `in depth` no longer fail single-word validation.
- Repaired stale saved examples and translations at review time, bounded examples to one sentence, and replaced low-level AI schema errors with a recoverable retry message.

## [0.8.14-beta.0] - 2026-07-17

### Fixed

- Prevented the vocabulary “今日学习” action from blanking the app when an older FSRS card contains a future `lastReview` timestamp after a device-clock rollback or legacy migration.
- Preserved the affected term and its learning history by aligning only the scheduler clock at review time; completing the card writes back a valid current schedule.
- Extended browser and installed-Android vocabulary QA with the exact future-review fixture, direct-recall card, interval previews, successful rating, persisted schedule repair, and zero-overflow checks.

## [0.8.13-beta.0] - 2026-07-16

### Added

- Clickable vocabulary collections for textbook terms, question terms, mastered terms, and the complete library, with category counts and book-aware filtering.
- Expandable vocabulary rows that keep dictionary meaning concise and reveal context, bilingual examples, optional AI supplements, and an exact source-return action on demand.
- The Fly View / 飞阅 product identity across the opening, home, PWA metadata, Android label, launcher icons, and native splash assets.
- Dedicated mobile CDP coverage for the opening brand, semantic collection controls, 44 px touch targets, category isolation, expanded rows, source actions, and overflow.

### Changed

- Recent vocabulary entries now open the corresponding expanded library record instead of acting as static text.
- Vocabulary category changes return to the top after React commits, preventing a previous scroll-position race.
- Motion remains limited to short opacity/translation feedback; text geometry is never scaled or stretched.

### Fixed

- Replaced the stale Capacitor launcher artwork that was still visible in Android builds.
- Updated Target 4 QA to validate the real image-based opening mark and the new progressive vocabulary disclosure.

## [0.8.12-beta.0] - 2026-07-16

### Added

- FSRS-based vocabulary scheduling with a 90% target retention, per-card stability/difficulty state, review history, and visible next-interval previews.
- Same-session reinforcement: words marked forgotten or fuzzy return at the end of the current session without inflating daily completion counts.
- Session summary for remembered, fuzzy, and forgotten outcomes.
- A maintained `CHANGELOG.md` and a screenshot-backed vocabulary review audit.

### Changed

- Vocabulary review now opens directly on a concise dictionary-meaning retrieval quiz; the old extra reveal step was removed.
- Distractors prefer the same word/phrase kind and part-of-speech family, strip answer-revealing grammar prefixes, and remain bounded in length.
- Answer cards keep the dictionary meaning and short bilingual example visible while moving context, morphology, and optional AI help into progressive disclosure.
- Examples are shortened around the saved source occurrence, and every new card resets its internal scroll position.

### Fixed

- Invalid legacy source offsets are cleared instead of highlighting unrelated text.
- Reinforcement attempts no longer count as extra daily reviews or reschedule the same card multiple times.
- Legacy vocabulary records migrate to FSRS state without losing book, source, context, AI, or streak data.
- A fallback review card now upgrades in place when the asynchronous dictionary finishes loading, avoiding stale or incomplete answer choices.
- Android 16 Back handling now uses one deduplicated hierarchy across Capacitor and document bridge events; a temporary predictive-back compatibility opt-out keeps the existing sheet, immersive, session, and route priority reliable.

## [0.8.11-beta.0] - 2026-07-16

- Made flashcard answers dictionary-first and kept contextual/AI meanings as supporting evidence.
- Added longest-match phrase saving, exact source offsets, short underlined bilingual examples, and a fixed bottom rating dock.
- Added phrase-aware browser and installed-Android vocabulary QA.

## [0.8.10-beta.0] - 2026-07-14

- Stabilized draggable sheets with fixed chrome and contained scrolling.
- Added chapter completion/next-chapter controls and bounded DeepSeek reading/question assistance.
- Stored Android API keys with Android Keystore-backed AES-GCM.

## [0.8.9-beta.0] - 2026-07-14

- Replaced experimental folder/3D navigation with a quiet reading-product hierarchy and stable opacity-only route transitions.
- Reworked Home, Vocabulary, Practice, Notes, and Settings around one live route shell.

## [0.8.8-beta.0] - 2026-07-13

- Limited experimental motion to geometry-only layers and added transition resilience checks.

## [0.8.7-beta.0] - 2026-07-13

- Added source-aware motion continuity and interrupted-navigation cleanup.

## [0.8.6-beta.0] - 2026-07-13

- Introduced the folder-style learning workspace and cinematic transition prototype later retired in 0.8.9.

## [0.8.5-beta.0] - 2026-07-13

- Completed a five-round product maturity pass across reading, vocabulary, practice, notes, and Android behavior.

## [0.8.4-beta.0] - 2026-07-13

- Hardened product state, content loading, interaction regressions, and Android release verification.

## [0.8.3-beta.0] - 2026-07-12

- Added the quiet aperture frontend, richer lexical cards, and expanded browser QA.

## [0.8.2-beta.0] - 2026-07-12

- Added validated DeepSeek context-correction proposals, acceptance, reuse, and export boundaries.
