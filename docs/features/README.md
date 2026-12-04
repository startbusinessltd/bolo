# Bolo feature briefs: index

> Note: the verification report (`Bolo-Verification/REPORT.md`, 3 Dec 2026) predates the owner's MySQL decision and still says Postgres in a few places; read those as MySQL (`../decisions/ADR-001-database-mysql.md`).

One easy-to-read brief per big roadmap item. Each brief answers: what is it, what is wrong today (with real file names), what will the user see, how it works, what the owner must decide, how to build it in one-day steps, how to test and undo it, and how we know it worked.

Sources: the verification report (`Bolo-Verification/REPORT.md`, `DEFECTS.md`, 3 Dec 2026) and the real code in `app/`. Anything that could not be verified is marked "unverified" or "guess" inside the brief. Competitor and legal statements are from general knowledge, not checked. Nothing here is legal advice.

How to use: read "In one minute" and "Decisions the OWNER must make" first. Build only from the milestones. Status values: Not started, In progress, Done. Update the Status column here and in the brief when it changes.

Effort: S = about 1-3 days, M = about 4-10 days, L = more than 10 days (one developer, rough).

| ID | Feature | Why it matters (one line) | Effort | Depends on | Status | Owner decisions needed |
|---|---|---|---|---|---|---|
| [FEAT-001](FEAT-001-streaming-voice.md) | Streaming, interruptible voice conversation | Replies take about 3.5-5.5 s (estimate) and cannot be interrupted by talking; it does not feel like a call | L | none to start; safer after 003 M1 and 019 | In progress (M1-M2 built) | STT provider; own gateway vs framework; latency target; server region |
| [FEAT-002](FEAT-002-mysql-database.md) | Real database (MySQL 8) with safe migration | JSON files rewritten whole are a data-loss and scale risk | L | none (do 020 backup drill first) | In progress (first release built, off by default) | Managed vs own MySQL; when; phone-number storage; backup retention; who administers it |
| [FEAT-003](FEAT-003-events-analytics.md) | Event and analytics pipeline, admin pages | We cannot see activation, minutes spoken, funnel or AI cost per user | M | none (better with 002 later) | Done | Own vs vendor; retention; "activated" definition; AI prices |
| [FEAT-004](FEAT-004-multilingual-ui.md) | Multilingual UI (Hindi first) | The tutor is bilingual but every button is English only | M | none | In progress (milestones 1-2 built) | Languages after Hindi; translation source; terms to keep |
| [FEAT-005](FEAT-005-notifications.md) | Notifications: "Kai is calling", streak reminders | No reminders exist; the main retention loop is missing (D4) | M | none (push is better after 002, 020) | In progress (local reminders built) | Local only vs push; how pushy; tone |
| [FEAT-006](FEAT-006-payments-plans.md) | Payments and plans (Play Billing) or free launch, GST, refunds | Prices and PRO labels exist but nothing is enforced or payable (D3, D5) | S (free launch) / L (paid) | 003, 002, 007 for paid | In progress (Play build hides prices) | Free vs paid launch; prices; GST handling; Family plan |
| [FEAT-007](FEAT-007-age-gate-minors.md) | Age gate and minors policy | A tick-box 18+ guards calls only; DPDP risk for under-18s | M (+ legal time) | none | Not started | Age rule (18+ only?); Kids mode yes/no; parent verification |
| [FEAT-008](FEAT-008-pronunciation-scoring.md) | Real pronunciation scoring | The "heatmap" is an AI guess from text, not from sound | L | 019, 003 | Not started | Provider; accent policy; voice-data consent |
| [FEAT-009](FEAT-009-voice-emotion-adaptation.md) | Voice-emotion adaptation | "Emotion adaptive" is a word-count rule today | M | better after 001, 019 | Not started | Claim wording; default on/off; real emotion model? |
| [FEAT-010](FEAT-010-memory-graph.md) | Memory graph with follow-ups | Kai remembers short undated facts; most are never used | M | none (better with 002, 019, 005) | Not started | What Kai may remember; follow-up timing |
| [FEAT-011](FEAT-011-instant-first-call.md) | Instant first call, account later (guest first) | Sign-in comes before value; first call takes 3.5-5 min | M | 003, 007 (002 helps) | Not started | Free guest minutes and daily cap; age step; keep setup screens? |
| [FEAT-012](FEAT-012-video-avatar.md) | Video/animated avatar for Kai | Kai is a photo with a ring; a moving face is a wow moment | L | 001 (strongly) | Not started | Photo vs stylised art; tool; who makes art; real-time video? |
| [FEAT-013](FEAT-013-group-rooms-ai-host.md) | Group rooms with an AI host | Extends Bolo Connect (rare strength) to safe group practice | L | 001, 019, 020, 007, 003 | Not started | SFU vs mesh; AI-only rooms first; moderation owner; free/paid |
| [FEAT-014](FEAT-014-shadow-mode-accent-mirror.md) | Shadow mode and accent mirror | A proven repeat-after-me exercise; cheap to run | M | none (008 optional) | Not started | Languages first; accent policy; free or Pro |
| [FEAT-015](FEAT-015-curriculum-from-errors.md) | Curriculum from error patterns | The weekly plan ignores the mistakes learners really make | M | better with 002, 003, 019, 010 | Not started | How visible error counts are; category list; languages |
| [FEAT-016](FEAT-016-widgets-lockscreen-streak.md) | Widgets and lock-screen streak | A home-screen streak tile brings people back without notifications | M | none (value after 005, 003) | Not started | Android only?; design; worth it now? |
| [FEAT-017](FEAT-017-leagues-friends-referral.md) | Leagues, friends, streak freeze, referral | Retention and cheap growth; streak freeze can start now | M | 002, 007, 003 (freeze alone: none) | Not started | Order of the four parts; reward cost; fraud policy; minors |
| [FEAT-018](FEAT-018-camera-image-missions.md) | Camera/image missions | "Describe what you see" lessons; needs vision AI and privacy care | M | 019, 007, 003 | Not started | Vision provider; minors and photos; what may be photographed |
| [FEAT-019](FEAT-019-ai-provider-layer-eval.md) | AI provider layer with an evaluation set | Models are hard-coded; no way to swap safely or measure quality | M | none | In progress (built, not run with real keys) | Providers; who defines "good"; quality bar to switch |
| [FEAT-020](FEAT-020-production-operations.md) | Production operations: deploy, TURN, monitoring, backups with tested restore, cost dashboard | Closed-beta conditions and launch blockers in one place | M | none (cost dashboard needs 003) | In progress (tooling built; TURN not deployed) | Hosting; on-call person; alert channel; backup place |
| [FEAT-030](FEAT-030-level-certificate.md) | Shareable level certificate (CEFR + Bolo score 10-160) | A WhatsApp/LinkedIn card brings new learners for free | S | 007 | Done (branch phase4-growth, switch CERTS) | Name on card; wording; domain links |
| [FEAT-031](FEAT-031-goal-tracks.md) | Goal tracks: job interview, work English, IELTS speaking mock with estimated band | A clear "get ready for X" path keeps learners coming | M | none | Done (branch phase4-growth, switch TRACKS) | "IELTS" wording; free vs Pro; calibration |
| [FEAT-032](FEAT-032-friends-shared-streaks.md) | Friends by link/QR, shared streaks, weekly joint quest | Friend streaks raise daily practice | M | 007 | Done (branch phase4-growth, switch FRIENDS) | Minor rule; quest reward; App Links |
| [FEAT-033](FEAT-033-india-pricing-upi-family.md) | India pricing, UPI autopay, Family plan | Revenue in the way Indians pay | L | 006, 003, 007 | Briefed (waiting for owner) | Prices; Play vs Razorpay; family size; GST |
| [FEAT-034](FEAT-034-parent-dashboard-weekly-report.md) | Parent dashboard + weekly report for 13-17 | Parents trust and pay | M | 007 | Briefed (waiting for owner) | What parents see; channel (paid?) |
| [FEAT-035](FEAT-035-indian-explanation-languages.md) | App screens in Tamil, Telugu, Bengali, Marathi | Reach beyond Hindi/English | M | 004 | Briefed (waiting for owner) | Order; paid reviewers; fonts |
| [FEAT-022](FEAT-022-phase3-advanced.md) | Phase 3: honest pronunciation, FSRS review, talk over Kai, server memory, offline start | Fixes five tech-review findings (fake score, fixed boxes, tap-only interrupt, phone-only memory, no offline) | L | 008, 001, 010, 021, 002 | In build | Pronunciation provider; APK size for VAD; offline units |

## Recommended build order

Do the "keep the shop open" and "see what is happening" work first, then the core feel, then growth, then the big bets.

1. **FEAT-020** (M1-M3: live-server check, TURN, tested restore): these are the report's closed-beta conditions.
2. **FEAT-019** (M1, M3) and **FEAT-003** (M1, M3) in parallel: a safety net and the first real numbers.
3. **FEAT-007** M1-M2 (decide the age policy and remove unbuilt promises) and **FEAT-006** M1 (free launch cleanup or the decision to charge).
4. **FEAT-005** local notifications and **FEAT-004** Hindi UI in parallel: retention and reach, both start on today's code.
5. **FEAT-001** (M1 measure, M2 cheap wins, then the gateway): the biggest product gap; start M1 as early as step 2.
6. **FEAT-002** MySQL (decided, see `../decisions/ADR-001-database-mysql.md`) before public launch or a few thousand users; then **FEAT-011**, **FEAT-010**, **FEAT-015**, **FEAT-017** (freeze first).
7. Later bets: **FEAT-008**, **FEAT-009**, **FEAT-014**, **FEAT-016**, **FEAT-012**, **FEAT-018**, **FEAT-013**.

## Rules for every brief

- A milestone is about one day and lists the files it touches so people can work in parallel without clashing.
- Every feature has a kill switch or flag and a plain rollback.
- The quick fixes (D1, D2, D3, D6 and others) are handled separately; briefs mention them only where they overlap.
- Milestones marked "first release" are the smallest useful thing to ship.
