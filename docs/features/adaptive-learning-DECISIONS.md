# Decision Records: Adaptive Learning and companions

Date: 2026-12-10. Format per record: Question, Options, Pick, Why, Undo, Review. Records marked OWNER were decided by the owner before this work and are not reopened.

**D-01 OWNER. Database.** MySQL for all new transactional data. Never Postgres. Undo: not planned. Review: never.

**D-02 Camera entry points.** Options: Home tile; Explore tile only; Explore tile plus a button on optional vision days. Pick: Explore tile "Smart Vision" plus a contextual "Scan something near you" on day cards that have an optional vision task. Why: Home already has one new card (path); the camera is optional and needs a provider that is pending, so it must not take prime space. Undo: move the tile, one file. Review: when a provider is chosen.

**D-03 JSON vs MySQL split.** Options: all JSON files; all MySQL; authored content in JSON files, runtime in MySQL. Pick: curriculum is versioned JSON files in the repo, validated, seeded by script into MySQL JSON columns; the engine reads MySQL only; all learner and exchange data is MySQL-only with no JSON twin (owner decision). Why: files give review, diff and version history; MySQL gives admin release control, pinning per learner and no deploy for a content fix. Undo: the engine reads one repo module, so a loader from files is possible. Review: after first content release.

**D-04 Assessment before enrollment.** `assessments.enrollment_id` can be NULL. Why: the recommendation uses the initial result, and the roadmap is made after the choice. Undo: none needed.

**D-05 Revision approach.** See D-12.

**D-06 Scoring approach.** Options: AI gives all scores; deterministic only; deterministic plus STT confidence plus one rubric call. Pick: the third (contract 6). Why: items are graded by the server so they cannot be faked from the phone; AI is used only where judgement is needed, once per block, in the existing `assess` task; failure leaves a score "not measured" instead of a guess. Undo: weights are config. Review: after 100 real learners.

**D-07 Vision provider pending.** Pick: build camera UI, validation, usage, a provider-independent backend contract, PENDING state with 503; no model chosen; migration 007 and `/api/vision/lessons|wrong` stay reserved; `camera-learning.md` Gemini decision is superseded. Why: owner instruction; no fake detection. Undo: add an adapter file and set `VISION_PROVIDER`. Review: when the owner picks a provider.

**D-08 Age gate.** Pick: launch 18+ only. Server needs `AGE_GATE=1`, `MIN_AGE=18`; new routes check `bandOf() === '18+'`; otherwise the feature reports `AGE_GATE_REQUIRED`. One constant (`LAUNCH_BANDS`) opens 13+ later after a safety review. Why: owner decision 2026-12-06; exchange with strangers needs adults. Owner must set the env values in production.

**D-09 Recommendation gap (45+ min, deadline 22 to 41 days or none).** The blueprint order leaves it open. Pick: 30-day (rule P6). Why: 30-day is the default recommendation.

**D-10 Gating.** Soft for 20 and 30-day (continue, add targeted revision, retest within 48 hours, a second miss is accepted); hard for 45-day stages (next days locked until a repair row and a retest pass, with a help offer after 3 failed tries). Why: blueprint. Hard gate never blocks viewing the roadmap or revising.

**D-11 Path switching.** Allowed in any direction, credit by mastery threshold per target path (60, 65, 70), never credits checkpoint, stage or final days, old enrollment kept as `switched`, nothing deleted. Why: owner approved switching with credit; thresholds follow the targets of each path.

**D-12 Revision storage.** Options: use only `user_data` vocab cards; add a server table. Pick: new table `revision_items` (stores FSRS fields), computation stays in the one existing `srs.ts` (the phone runs `review`, the server validates and applies the path ladder). Why: `user_data` has a 300-item vocab cap and a 600 KB document, and cannot be queried by unit or due date for planner, reports and analytics. A 3-line retrievability mirror on the server is tested against `srs.ts`. Undo: drop table; the cards also remain computable from history only for new items, so decide before launch. Review: after load test.

**D-13 New-item caps vs exposure.** Blueprint B1-03 (20/30/45 = up to 12/10/8 new) and B2-03 (more listed items) conflict. Pick: "taught" items obey the cap, extra "exposure" items are allowed up to +4. Why: keeps both numbers true and measurable (validator V8).

**D-14 Catch-up Option B differs per path.** p20 merge pairs of lesson days into lighter sessions; p30 absorb up to 3 days into weekly reviews and day 28; p45 only extend (no compress). Why: blueprint table. A short path cannot extend freely (deadline), a long path must not be squeezed.

**D-15 Transcripts.** Not stored server-side. Only error-pattern samples (max 3, 200 characters, 30 days). Day 3 and Day 4 self-introduction is not recorded; before/after recordings are out of scope. Why: privacy promise.

**D-16 Block split.** The Part B table is canonical (p20 5/8/12/8/7/10/5, p30 5/6/10/7/8/4, p45 5/5/10/7/3 + 15 optional); the sample Day 9 in B4-06 is illustrative. Why: the table is the one the validator can check.

**D-17 Units.** The blueprint table has 19 units but day tables teach six more skills on their own days. Pick: 25 units (adds SENTENCE, RESCUE, LISTENSKILL, PRONUN, CLARIFY, ADVICE; blueprint "24" was an approximate count). Where day tables and the unit table disagree the day tables win (e.g. 30-day day 9 is third person; day 13 is shop). 95 total days (not 90).

**D-18 Two levels.** Learner's own `self_level` is stored apart from `ai_level` (estimated). Lessons use `ai_level`; exchange shows `self_level` and the AI level range only as a hint.

**D-19 Learner tier choice.** A manual tier choice wins over the planner for that day only and is logged as a `LEARNER` adjustment.

**D-20 Usage accounting.** New kind `lesson` (90/60 per day) for program AI calls; existing `chat` counter untouched so free tutor chat still works; `stt` reused as is (docs recommend higher `DAILY_STT`). Why: program days are heavy and must not eat the free chat; one new counter is easy to explain to the owner.

**D-21 Goals.** The seven existing goals map to five path goals: career to work, exams to study, travel, confidence, culture and relationships to daily.

**D-22 Language rollout.** English first fully authored; all 16 languages stay in the app; meanings keyed by language code with `hi` required. A language gets programs only when a published release exists. Why: owner choice to keep all 16 and improve weak ones; no half-made curriculum.

**D-23 Time and testing.** Day logic in IST; a non-production env `BOLO_TEST_NOW` (read by `server/learning/clock.js`) lets tests move time. Never active in production.

**D-24 No new packages.** The content validator is hand-written (no ajv); tests use puppeteer-core already present.

**D-25 Exchange invitations.** "Now" or within 24 hours only; no calendar booking in version 1. A call starts only when both accepted AND both sent `xjoin`. Invitations target a public `uid`, never a mobile. Why: simple and safe; calendar needs notifications that do not exist yet.

**D-26 Exchange extends the existing call system.** `community.js` gets hooks (`joinExchange`, `onReport`, `exchangeGate`, blocked helper); WebRTC, queue, blocks, reports, strikes stay. `human-practice-call.md` phases (captions, translate, correct, report; migrations 005, 006) are built inside M9, not duplicated.

**D-27 Hints and captions.** Captions only with consent from both sides; hints private by default, shared only when both press share; errors in caption flows use `captions_state.why` so a call is never ended by a caption failure. Topic cards and hints library are static JSON; AI hints only when captions feature and consent are on.

**D-28 Admin tuning.** Admin can change only whitelisted rule numbers (`rule_overrides`), every change audited; content changes only through new versions and release status, never by editing a published row.

**D-29 Learner intelligence.** One server profile (`learner_profiles`), fed by events from modules through `signals.js`; recommendations capped at 3, expire in 7 days; "AI before Human" order kept (a learner with low speaking is nudged to AI practice before exchange).

**D-30 Parallel build layout.** Route files discovered by a loader and per-area phrase books and route manifests, so parallel milestones do not edit the same shared files; shared files each have one named owner (contract 11).

**D-31 Privacy of analytics.** Buckets under 5 learners are shown as "<5"; no mobile numbers in any admin response.

**D-32 Resolved small conflicts.** Day 28 text "23 days" ignored (use real data); 30-day Day 12 vs 13 shop follows the table; 45-day Day 24 follow-ups uses STORY; day 41 DISCUSS#explain; day 42 CLARIFY; max one program day counted per IST day; final unlock needs 75% (p20, p30) or 90% (p45) of learning days done.

**D-33 No certificates or fluency promises.** The words are banned by validator and copy test; levels are always "estimated"; the report carries a disclaimer.
