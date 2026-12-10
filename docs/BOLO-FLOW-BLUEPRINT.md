# Bolo: Flow Blueprint and Gap Plan (5 Dec 2026)

This compares the owner's PDF, "Bolo Complete Feature & Purpose Blueprint" (154 features), with the current code on `main`.
Four agents read the code; nothing in the app was changed for this report.

**Legend:** ✅ Done, keep as it is · 🟡 Partial, extend the existing code · ❌ Missing, build it new (where and how is given below)
**Rule:** working modules are not rewritten. Each item is built on top of the code that already exists (blueprint principle "Preserve working implementation").

---

## 1. Scorecard

| Blueprint section | ✅ | 🟡 | ❌ | One-line state |
|---|---|---|---|---|
| 2. AI Tutor & Conversation (16) | 6 | 10 | 0 | Strong voice core; summary, memory and modes are thin |
| 3. Human-to-Human (17) | 1 | 5 | 11 | Only a random 1:1 voice call |
| 4. Learning Intelligence (14) | 2 | 11 | 1 | Data is collected but not turned into insights |
| 5. Learning Studio (15) | 2 | 8 | 5 | No grammar, reading or writing labs; A1 course only |
| 6. Scenario Simulator (10) | 1 | 7 | 2 | 8 scenarios; no scenario report |
| 7. Advanced / Future (10) | 1 | 5 | 4 | Camera, AR, voice journal and accents missing |
| 8. Motivation (9) | 4 | 4 | 1 | XP, streaks, badges and reminders are good |
| 9. Screens & UX (13) | 6 | 6 | 1 | No Studio hub, Help or accessibility settings |
| 10. Admin & Ops (15) | 0 | 9 | 6 | One shared admin key, no CMS or roles |
| 11. Backend (17) | 4 | 11 | 2 | Core data still in JSON, not MySQL |
| 12. Monetization (8) | 0 | 3 | 5 | Payments are a demo; Pro is set on the phone |
| 13. Trust & Safety (10) | 3 | 7 | 0 | Good age gate and moderation; no appeals or export button |
| **Total (154)** | **30** | **86** | **38** | About 20% done, 56% partial, 24% missing |

---

## 2. Target app flow (tab by tab)

Legend in the flow: **[✅]** exists · **[🟡+]** extend · **[❌ NEW]** build

```
Welcome → Login (OTP) → Age check [✅ on in production] → Language (learn + explain) [✅] → Goal [✅] → Mic [✅]
   → First talk with Kai (/live) [✅] → Home
          (level check = optional, later [✅]; public name asked only on the Call tab [✅ new])

┌─ HOME ─────────────────────────────────────────────────────────────────────────────┐
│ "Aaj ka plan" one button: Lesson → Talk → Review   [🟡+ link Recap → next step]    │
│ Continue lesson [✅] · Words due [✅] · Daily quiz [✅] · Weekly insight card [🟡+]  │
│ Learning Loop: Learn → Practise with AI → Talk to people → Feedback → Next [🟡+]  │
└───────────────────────────────────────────────────────────────────────────────────┘
┌─ LEARN (becomes "Studio") ─────────────────────────────────────────────────────────┐
│ Course path A1 [✅] → A2 / B1 / B2 units [❌ NEW]                                   │
│ Studio hub [❌ NEW]: Grammar Lab [❌] · Listening Lab [🟡+] · Reading Lab [❌]       │
│   Writing Coach [❌] · Pronunciation Lab [🟡+] · Vocabulary + Flashcards [✅]        │
│   Dictionary [❌] · Stories [🟡+] · Picture / Camera words [❌]                      │
│ Unit tests + level re-check [❌ NEW] · CEFR "can-do" map [🟡+]                        │
└───────────────────────────────────────────────────────────────────────────────────┘
┌─ KAI (AI tutor) ───────────────────────────────────────────────────────────────────┐
│ Tutor pick (13) [✅] + Exam coach & Speaking coach [❌]                              │
│ Modes: Free [✅] · Scenario [✅] · Guided / Q&A / Debate / Interview [🟡+ mode picker]│
│ Live talk: barge-in [✅] · explain in Hindi [✅] · new-word chips [🟡+ show them]    │
│ Recap: summary [✅] + topics · strengths · missions done · next lesson [🟡+]        │
│ Memory: view/forget [✅] + on/off consent switch [🟡+]                               │
└───────────────────────────────────────────────────────────────────────────────────┘
┌─ CALL / PEOPLE ────────────────────────────────────────────────────────────────────┐
│ Public name sheet [✅] · Random voice match [✅] · Block / report [✅]               │
│ + Native language & mutual exchange (Hindi⇄English) [❌]                             │
│ + Partner cards, filters, recommendations [❌] · Topic cards by level [🟡+]          │
│ + Text chat with translate [❌] · Post-call AI feedback (both agree) [❌]            │
│ + Group rooms (audio) [❌] · Video (later) [❌] · Friends: call a friend [🟡+]       │
└───────────────────────────────────────────────────────────────────────────────────┘
┌─ GAMES ───────────────────────────────────────────────────────────────────────────┐
│ Quizzes, leaderboard, rewards [✅] · Leagues by activity [🟡+] · Events [❌]        │
└───────────────────────────────────────────────────────────────────────────────────┘
┌─ PROFILE ─────────────────────────────────────────────────────────────────────────┐
│ Edit profile [✅] · Settings [✅] · Privacy [✅] · Download my data [🟡+ button]     │
│ Text size & contrast [❌] · Help & FAQ & report a problem [❌] · Membership [🟡+ real]│
└───────────────────────────────────────────────────────────────────────────────────┘
ADMIN (web): dashboard [🟡] · moderation [✅] · roles [❌] · lesson CMS [❌] · plans [❌] · push [❌] · tickets [❌]
```

---

## 3. Module by module: what stays, what gets built, and how

### 3.1 AI Tutor (section 2): ✅ keep the voice core
- ✅ **Keep:** voice loop, barge-in, pause/replay, voices and speed, explain-my-mistake, Hindi explanation, call-style reminder.
- 🟡 **Session summary + scenario report:** save `scenarioId`, `missionsDone` and the turn `newWords` in the session record. Recap adds "Missions 3/4 ✓", "Words you used", "Strong at …", and a **Next step** button (next lesson, scenario or review).
- 🟡 **New-word chips in Live:** the server already sends `newWords` each turn. Show a chip ("💡 *appointment*") that saves to Vocab with one tap.
- 🟡 **Mode picker:** on the tutor screen offer Free · Guided · Q&A · Debate · Interview. These are only different system prompts over the same `/api/chat`.
- 🟡 **Memory consent:** add a "Kai remembers me" switch in Privacy. When it is off, no new facts are saved. Also add recurring mistakes and saved words to the tutor context.
- 🟡 **Adaptive difficulty:** tie the TTS speed and word list to the CEFR level, and nudge the level after every 5 talks using the recap scores.
- ❌→ **New personas:** "Exam coach" (IELTS/Spoken English test practice) and "Speaking coach" (fluency drills), as two new entries in `data.ts`.
- Switches: `VOICE_STREAMING=1` should be on in production (already built). `PRON_PROVIDER` is the owner's choice (paid).

### 3.2 Scenarios (section 6): 🟡 more scenes, one report
- Add 8 Indian, everyday scenes: **shopping and bargaining, taxi/auto and directions, restaurant menu and diet, bank/ATM, college class, office meeting, presentation, doctor appointment booking**. Each is a data entry (missions + level), no new screen.
- Public speaking: a "60-second speech" scene with a structure checklist (opening, 3 points, close) scored in the Recap.
- The scenario report is the Recap upgrade from 3.1.

### 3.3 Human-to-Human (section 3): the biggest gap
1. **Native language + mutual exchange** (most valuable): profile gets `nativeLang`, and matching pairs A (Hindi→English) with B (English→Hindi). The match card shows "🇮🇳 Hindi native · learning English". Reuses the queue, safety and age gate.
2. **Partner discovery:** "People" list cards (avatar, name, languages, level, interests, "usually online evenings") with filters, plus a **Request to talk** button that sends an in-app invite. Only 18+ and safe accounts.
3. **Text chat** (between matched partners or friends only): saved messages, a **Translate** tap and **Correct me** (AI). Stored in MySQL; report/block from the chat.
4. **Post-call AI feedback:** off by default. Only if **both** tick "Help me improve" before the call is on-device captioning used, and after the call each person gets their own fixes and words. Nothing is stored except the summary.
5. **Topic cards:** a daily rotating deck by level (A1 "Your favourite food", B2 "Should college be free?").
6. **Partner feedback:** the stars already saved feed a private "good partner" score used in matching. Add a "Thanked by 12 learners" badge.
7. **Group rooms** (audio, max 6, a host, topic and level): phase C, needs a media server (LiveKit open source) or a mesh for ≤4.
8. **Video:** later; needs a TURN server and extra moderation.
9. **Tutor marketplace / community posts:** phase E, after payments.

### 3.4 Learning Intelligence (section 4)
- 🟡 **Mistake patterns:** tag each correction (tense, article, preposition, word choice, pronunciation) on the server, and show "Your top 3 mistakes" plus a fix lesson.
- 🟡 **Weekly insight:** "Improved: past tense ✓ · Practise: articles · Next: 2 lessons + 1 call", made from existing data.
- ❌ **Progress comparison:** the same 2-minute check every 4 weeks, shown as baseline vs now on one rubric (fluency, grammar, words, clarity).
- 🟡 **Placement:** add 6 quick taps (listen and choose, read and choose) to the spoken check, so it measures 4 skills.
- 🟡 **CEFR map:** a can-do list per level linked to units ("A2: I can order food ✓").
- 🟡 **Daily plan:** use available minutes and the weakest skill (both already known).

### 3.5 Learning Studio (section 5)
- ❌ **Studio hub screen** (Learn tab): a grid of 8 labs with progress rings.
- ❌ **Grammar Lab:** 30 core topics (tenses, articles, prepositions…), each with a 3-line rule in Hindi/English, 5 examples, 8 exercises (the quiz engine already has `mcq`) and a remedial loop to FSRS.
- 🟡 **Listening Lab:** clips from the TTS voices at 3 speeds, questions, and a **Show transcript** button.
- ❌ **Reading Lab:** graded passages A1–B2 (AI-generated, then reviewed), tap a word for its meaning and to save it, plus 3 questions.
- ❌ **Writing Coach (voice-first):** speak or type a few lines; AI returns corrections, a better version, and a "rewrite it" step. Zero typing stays possible by dictating.
- ❌ **Dictionary:** search box plus voice search, meaning in the explain language, audio, examples and save. An AI lookup cached on the server.
- 🟡 **Course A2–B2:** extend `skeleton.json` with 30 more units (AI draft and review), same lesson engine.
- ❌ **Unit tests and re-check:** a 10-question test at the end of each unit; a level re-check every 5 units.
- ❌ **Picture/Camera words:** phase E (camera plugin plus a vision model).

### 3.6 Motivation (section 8): ✅ mostly good
- 🟡 **Leagues:** weekly groups of 30 with similar XP, top 5 move up. Opt-in, 18+ only.
- 🟡 **User weekly goal:** "Speak 60 min this week" picker.
- ❌ **Community events:** "Sunday Speaking Club" scheduled group rooms (needs 3.3 rooms).

### 3.7 Screens & UX (section 9)
- ❌ **Help & Support** in-app: FAQ (10 questions, en/hi), "Report a problem" form (text or voice, with app logs), and a contact line.
- ❌ **Accessibility:** text size (S/M/L/XL), high contrast, reduce motion (already respected), captions always on.
- 🟡 **Progress screen:** add a "Mistakes" tab and a "Milestones" tab in one place.

### 3.8 Admin, Backend, Money (sections 10–12)
- **Money (first in this group):** server-side plans (`free / pro / family`), **Google Play Billing** (UPI works through Play), daily AI caps per plan, and a revenue tile in admin. Stops "Pro is set on the phone".
- **MySQL for core data:** move users, progress, community and moderation from JSON to MySQL (owner decision: MySQL). The DB layer already exists for 3 stores; reuse it. Add a MySQL dump to backups.
- **Admin roles:** staff accounts with roles (owner, admin, moderator, content, support) instead of one shared key, plus a per-staff audit log.
- **Lesson CMS:** an admin page to edit, review and publish units and lessons (today they are AI-filled JSON).
- **Push notifications (FCM):** streak, partner request, chat message, events. Firebase is free.
- **Support tickets:** from "Report a problem" into an admin queue.
- **Object storage:** S3-compatible (e.g. Cloudflare R2) for TTS cache and future media.
- **Appeals:** "Appeal this decision" on a suspension screen, which goes to the moderation queue.

---

## 4. "Best version" ideas (beyond the PDF, made for Indian learners)
1. **One-tap daily 10 minutes:** Home has one big button that runs Lesson (3 min) → Talk with Kai (5 min) → Review (2 min). This is the core loop, without making the learner choose.
2. **Hindi⇄English exchange as the hero feature:** Indian learners help each other (a Hindi speaker practising English with an English-fluent learner of Hindi, also Tamil/Telugu⇄Hindi). Free for both, and no other app makes this its centre.
3. **Voice notes with partners** (async, like WhatsApp): less scary than a live call for shy beginners. The AI can review your own note.
4. **Job-ready tracks with proof:** Interview, BPO/customer support, Office English, each ending in a shareable certificate (CERTS is already built).
5. **Hinglish-aware tutor:** accept Hinglish answers, then show the full-English version, instead of marking them wrong.
6. **Low-data mode:** text-first lessons, compressed MP3 voice (done), offline units (done), for 2G/3G users.
7. **Parent view for teens (family plan):** weekly email/SMS of the teen's progress (needs consent).
8. **Confidence meter (self-rated, not claimed as a test):** after each talk, "How did that feel? 😟🙂😄", charted over weeks.

---

## 5. Build order (phases)

| Phase | What (all reuse existing code) | Needs owner | Size |
|---|---|---|---|
| **A – Quick wins** | Recap upgrade + scenario report + Next step; new-word chips in Live; 8 new scenarios + public speaking; memory on/off; Download-my-data button; report from chat/profile + appeal; Help & FAQ; text size; weekly insight card; mistake tags | nothing | ~1–2 days |
| **B – Learning Studio** | Studio hub; Grammar Lab; Listening Lab with transcript; Reading Lab; Writing Coach; Dictionary; unit tests; level re-check + comparison; CEFR can-do map; A2 units | content review (AI draft) | ~4–6 days |
| **C – People** | native language + mutual exchange; partner cards + filters + request; text chat + translate; topic cards; partner score; post-call AI feedback (opt-in); friends can call | TURN server for reliable calls | ~5–7 days |
| **D – Platform & money** | server plans + Play Billing + plan quotas; MySQL for core data + backups; admin roles + audit; lesson CMS; FCM push; support tickets; object storage | prices, Play Console, Firebase, MySQL server | ~6–8 days |
| **E – Advanced** | group rooms + Speaking Club events; leagues; camera words; voice journal (consent); accent library; video; tutor marketplace; school/corporate plans; AR | budget, legal | later |

**Decisions the owner must make before D/E:** prices (₹199/₹1,499 proposed), Play Billing on, Firebase project, which MySQL server, TURN provider, whether to allow video, and the paid pronunciation/STT providers.

**Success metrics to add on the way:** D30 retention, lesson start→complete, weekly speaking minutes per learner, mistake recurrence, repeat partner calls, AI cost per active learner, free→paid, and report response time.

---

## Owner's direction (2026-12-05) and the new build order

Decided by the owner after the ChatGPT vision chat:
- **Who:** everyone 13+. 18+ get the full app, 13–17 get safe mode (AI only, parent consent), under 13 later ("Bolo Kids").
- **First focus:** students + job seekers. **Language:** English first (A1→B2). **Order:** AI first, then human.

### Phase A — AI core + Learning Loop (started)
| # | Item | Status |
|---|------|--------|
| A1 | "I am a…" on the goal screen: Student / Job seeker / Working / Daily life (saved inside `goals`, so it syncs and reaches the tutor) | ✅ built |
| A2 | Existing learners pick it with one tap on Home | ✅ built |
| A3 | **Bolo Learning Loop** card on Home: Learn → Practise with AI → Talk to a person (adults only) → See report, tuned per learner type | ✅ built |
| A4 | 9 new role-plays: HR round, phone screening, group discussion, first day in college, IELTS cue card, team stand-up, presenting your project, shopping, asking directions | ✅ built (photos reuse the closest scene; new photos need the owner's OK because image generation is paid) |
| A5 | Role-plays ordered for the learner: their type first, then goals, easier first | ✅ built (Home, Explore, weekly plan) |
| A6 | Recap upgrade: role-play report (missions ticked), new words, "Next step" button (retry or next role-play) | ✅ built |
| A7 | Tutor modes on the Tutor screen: Speaking coach, IELTS coach (mock test + estimated band), Interview coach, Grammar expert | ✅ built |
| A8 | "Kai remembers me" switch (Privacy), My Language Intelligence card (Progress), Help & FAQ screen, text size (Settings), Download my data (one-time link) | ✅ built |

### Phase B — Learning Studio + English A2→B2 course (started)
| # | Item | Status |
|---|------|--------|
| B1 | Studio hub (`/studio`, tile on Home): course, labs, listening, pronunciation, words, stories, with progress rings | ✅ built |
| B2 | Grammar Lab: 24 topics A1→B2, rule in Hindi/English, 5 examples, common mistake, 8 exercises each (192) | ✅ built (content AI-drafted: needs a teacher's review) |
| B3 | Reading Lab: 16 passages A1→B2, tap a word for meaning + save, listen, 3 questions | ✅ built (review content) |
| B4 | Writing Coach: speak or type, AI score + fixes + better version + tip, rewrite, save words | ✅ built (needs AI key to test) |
| B5 | Dictionary: type or say a word, AI meaning in your language, examples, synonyms, save; cached for offline | ✅ built (needs AI key to test) |
| B6 | English course A2→B2 units (30 units), unit tests, level re-check every 5 units | built (v9.1) — Studio → English Path; content AI-drafted, needs teacher review |
| B7 | Lab and English Path progress in the cloud (`studio` in the synced document; old phone copy moved over once) | built (v9.2) |

### Phase C — People (partner exchange, rooms) · Phase D — platform and money
Unchanged from the sections above; started only after Phase A.

### Part 1 "Paisa" (D1, from the simple plan doc) — built (v9.3)
| # | Item | Status |
|---|------|--------|
| P1 | Plans on the server (`PLANS_ON`, default off = everyone full app); `/api/billing`; `plan` in `/api/me` | ✅ built |
| P2 | Daily AI limits per plan (`FREE_DAILY_*` for free, `DAILY_*` for Pro/Family) | ✅ built |
| P3 | Google Play subscription check on the server (`/api/billing/play/verify`: account id, token reuse, acknowledge, renewal re-check) | ✅ built, tested with a mock Google (qa/v11-billing.mjs) |
| P4 | Admin "Plans & revenue" card + grant/take-back form | ✅ built |
| P5 | New plan screen (no demo unlock), "Get Pro" on the daily-limit screen | ✅ built |
| P6 | Play Billing plugin in the Android app (`cordova-plugin-purchase`) | ⏳ needs owner OK to install; Play Console products `bolo_pro` / `bolo_family` (base plans `monthly`, `yearly`) + service account key |
