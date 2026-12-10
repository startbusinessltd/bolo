# Human Practice Call Upgrade - Technical PRD

> Owner's standard format (2026-12-07). Database is MySQL. Simple words.
> Marks: ✅ already built, ⏳ new. File paths are inside `bolo-app/app/`.

## Overview
This document outlines the requirements for upgrading the human-to-human audio practice call in Bolo. The call already works (matching, peer-to-peer audio, report, block). The system will add optional live captions, translation, on-demand correction, a post-call AI report, cost control and a reliable TURN relay, so that students and job seekers learn more from each call.

```
 Phone A  <======= audio, peer-to-peer (TURN relay only if needed) =======>  Phone B
    |  \                                                                    /  |
    |   \--- /api/ws: match, signal, consent, caption text ---> NODE <-----/   |
    |                                                            |             |
    +-- own speech only (VAD cuts) -- POST /api/calls/captions ->+             |
                                                                 |
                     Groq whisper turbo (speech to text) <-------+
                     cheap text model (translate, correct, report)
                     MySQL (cost counters, reports). No audio is stored.
```

## Business Requirements

### Already built ✅
- Signed-in users find a partner by language, level, gender choice and mode (talk or challenge).
- Both people must accept before a call starts.
- Audio goes directly between the two phones.
- The other person sees only uid, username, avatar, language and level.
- A user can mute, change speaker volume, skip to the next person, rate, report and block.
- Reports can pause a person. An under-age report pauses at once for 24 hours.
- With the age gate on, only accounts in the `18+` band can be matched.

### Captions and learning ⏳
- Captions are off by default.
- Captions start only after both users agree, in every call.
- Either user can stop captions at any time.
- A user who says no can still talk normally.
- A user can see captions translated into their own language.
- A user can ask for a correction of one of their own sentences.
- Each person gets a private AI report about their own speaking after the call.
- All 16 languages stay available.

### Security and privacy ⏳
- Launch is for 18+ only (`MIN_AGE=18`).
- Audio and recordings are never stored.
- Each phone sends only its own speech, never the partner's voice.
- A report never contains the partner's sentences.
- The existing report and block features stay as they are.

### Cost ⏳
- Every paid feature is metered.
- Every paid feature has its own daily budget.
- When a budget is used up, that feature stops and the call continues.

### Cost estimates (₹93 = $1, not a bill)
| Item | Per call-minute |
|---|---|
| Captions (`whisper-large-v3-turbo`, $0.04 per audio hour) | ₹0.09 |
| Translation (text) | ₹0.05 |
| Report | ₹0.01 |
| All on | ₹0.15 |

- A 15-minute call with everything on is about ₹2.30.
- Example month: 1,200 calls x 15 minutes is about ₹2,800 with everything on.
- Groq bills at least 10 seconds for every speech request, so many tiny clips cost more.
- TURN relay traffic and on-demand correction are not in these numbers.

## Technical Requirements

### Database Schema
Today ✅: profiles are in `community.json`, the call log in `calls.json` (`server/community.js:155`), reports in `reports.jsonl` (`server/community.js:529`). MySQL holds only usage, user data and memory (`server/migrations/001`-`004`). There is no MySQL table for users or calls, so the new tables have no foreign keys.

New ⏳: one change per file, with a `-- down:` note (`server/db/migrate.js:1`). Add a store `calls` to `KNOWN_STORES` (`server/db/config.js:13`), with a repository in `server/db/repos/` that also works in `DB_MODE=json`.

`005_create_call_feature_daily.sql`
```sql
-- down: DROP TABLE call_feature_daily;
CREATE TABLE call_feature_daily (
  day        DATE NOT NULL,
  feature    VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,  -- captions | translate | correct | report
  requests   INT UNSIGNED NOT NULL DEFAULT 0,
  audio_ms   BIGINT UNSIGNED NOT NULL DEFAULT 0,                          -- billed ms (each request at least 10000)
  tokens_in  BIGINT UNSIGNED NOT NULL DEFAULT 0,
  tokens_out BIGINT UNSIGNED NOT NULL DEFAULT 0,
  cost_paise DECIMAL(12,4) NOT NULL DEFAULT 0,
  updated_at DATETIME(3) NOT NULL,
  PRIMARY KEY (day, feature)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

`006_create_call_reports.sql`
```sql
-- down: DROP TABLE call_reports;
CREATE TABLE call_reports (
  call_id    VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  mobile     VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,  -- owner of this report
  status     VARCHAR(12) CHARACTER SET ascii NOT NULL,                    -- pending | ready | too_short | failed
  data       MEDIUMTEXT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL,   -- report JSON
  created_at DATETIME(3) NOT NULL,
  PRIMARY KEY (call_id, mobile),
  KEY ix_call_reports_mobile (mobile, created_at),
  KEY ix_call_reports_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

- Consent is saved on the existing call row as `cap: { a: time, b: time }`. No new table.
- Captions text lives only in server memory. It is deleted after the report is made.
- Add `call_reports` to account erase (`server/erase.js`) and to the data export.

### API Endpoints

#### Existing ✅ (all need sign-in)
| Method and route | Body | Response and errors | Code |
|---|---|---|---|
| `GET /api/me`, `POST /api/me` | profile fields | profile; `BAD_USERNAME`, `USERNAME_TAKEN` | `server/community.js:629` |
| `GET /api/blocks` | - | `{ blocked }` | `:691` |
| `POST /api/blocks` | `{ uid }` | `{ ok }`; 404 `NO_USER`, 400 `BLOCK_LIST_FULL` | `:698` |
| `POST /api/blocks/remove` | `{ uid }` | `{ ok }` | `:706` |
| `POST /api/reports` | `{ uid, callId, reason }` | `{ ok }`; 400 `BAD_REQUEST`, 404 `NO_CALL` | `:713` |
| `POST /api/calls/feedback` | `{ callId, rating 1-5 }` | `{ ok }`; 404 `NO_CALL` | `:758` |
| `GET /api/rtc/config` | - | `{ iceServers }` | `:769` |

#### New ⏳
| Method and route | Body | Response | Errors |
|---|---|---|---|
| `POST /api/calls/captions` | multipart `audio`, `callId`, `seq` | `{ ok, text }` | 400 `NO_AUDIO`, 403 `NO_CONSENT`, 404 `NO_CALL`, 413 `TOO_LARGE`, 429 `BUDGET` / `RATE_LIMIT`, 502 `STT_FAILED` |
| `POST /api/calls/correct` | `{ callId, seq, native }` | `{ wrong, right, note }` | 404 `NO_LINE`, 429 `BUDGET` / `DAILY_LIMIT`, 502 `AI_FAILED` |
| `GET /api/calls/:callId/report?native=xx` | - | `{ status, report }` | 404 `NO_CALL`, 429 `BUDGET` |

- Only a participant of the call can use these routes (same idea as `callFor`, `server/community.js:181`).
- The report shape follows `/api/analyze` (`server/index.js:363`): fluency, grammar, up to 3 fixes, up to 4 words, one summary line.
- `GET /api/rtc/config` keeps the same answer shape, so old apps keep working.

#### WebSocket `/api/ws`
Existing ✅ (`server/community.js:382`, `src/lib/rtc.ts:289`):
- Phone sends: `auth`, `ping`, `find`, `cancel`, `accept`, `reject`, `signal`, `end`, `next`.
- Server sends: `ready`, `pong`, `queued`, `matched`, `declined`, `start`, `signal`, `ended`, `error`.
- Limits: 16 KB per frame (`:220`), text only (`:384`), 400 frames per 10 s (`:387`).

New ⏳:
| Direction | Frame | Meaning |
|---|---|---|
| server to phone | `start` gets a new field `features: { captions }` | this server supports captions |
| phone to server | `{ t:'captions', on, translateTo }` | I agree / I stop; `translateTo` is a language code or `''` |
| server to both | `{ t:'captions_state', you, peer, active, why }` | active only when both said yes |
| server to both | `{ t:'caption', seq, from:'you'\|'peer', text, translated }` | one finished sentence |

- Audio never goes over the socket. It goes by HTTP.
- A caption problem must use `captions_state.why`, never `t:'error'`. An `error` frame ends the call on the phone (`src/lib/rtc.ts:7`).

### User Interface Requirements

#### `/community` - lobby (`src/screens/CallLobby.tsx`)
- ✅ Choose language, gender choice and mode. Find, accept, reject.
- ⏳ One short line: "Captions are optional. Both people must agree."

#### `/community/call` - live call (`src/screens/CallRoom.tsx`)
- ✅ Timer, mute, report, end, conversation starters. "More": speaker, next person, block.
- ⏳ "Captions" button, off at the start of every call.
- ⏳ First tap opens a consent sheet: speech is sent to our server and an AI provider; audio is not saved. Buttons: "Turn on", "Not now".
- ⏳ The partner sees the same question. Show "Waiting for partner" until both agree.
- ⏳ A clear badge shows while captions are on.
- ⏳ Translate switch. The target language comes from the user's profile (no typing).
- ⏳ "Correct this" on the user's own caption lines.
- ⏳ Errors: "Captions paused" for budget, network or speech failure. The call continues.

#### `/community/call` - summary
- ✅ Length, end reason, XP, star rating, next match, report, block.
- ⏳ "Your speaking report" card: loading, ready, call too short, or not available. Shown only if captions were on.

#### Text and languages
- New app text goes into `src/locales/en.ts` and `src/locales/hi.ts`.

## Implementation Phases

### Phase 0: Current call - ✅ COMPLETED (in code)
**Objective**: Match two people and let them talk safely.
**Tasks**
1. Matching and signaling (`server/community.js:210`, `:255`).
2. Peer-to-peer audio (`src/lib/rtc.ts:229`).
3. Report, block, rating, 18+ check, coturn credentials.

**Deliverables**: working call. Whether TURN is set up on the live server is an open question.

### Phase 1: Prove the risks and set up TURN - ⏳ PLANNED
**Objective**: Know that captions can work on real Android phones.
**Tasks**
1. Test on 3 or more phones: during a live call, can the WebView also read and record the mic track? Check partner audio stays clean.
2. Measure delay, battery, heat and echo from the loudspeaker.
3. Choose the TURN provider (coturn or Cloudflare) and test on mobile data.

**Deliverables**: go / no-go note. Captions are not built until this passes.

### Phase 2: Metering and budgets - ⏳ PLANNED
**Objective**: No paid feature runs without a limit.
**Tasks**
1. Migration 005, repository, per-feature budget check.
2. 80% and 100% alerts, like `server/usage.js:61`.
3. Show today's cost per feature in admin.

**Deliverables**: counters and budget stop, with tests.

### Phase 3: Captions with consent - ⏳ PLANNED
**Objective**: Optional live captions.
**Tasks**
1. Consent frames and state in `server/community.js`.
2. Cut own speech with voice activity detection and upload it.
3. Speech to text with `whisper-large-v3-turbo` and send `caption` frames.

**Deliverables**: captions for both users, off by default.

### Phase 4: Translation and correction - ⏳ PLANNED
**Objective**: Help the user understand and improve.
**Tasks**
1. New AI tasks `translate` and `correct` on the cheap text model (`server/ai/config.js:5`).
2. Translate caption text only, never audio.
3. "Correct this" button and route.

**Deliverables**: translated captions and corrections.

### Phase 5: Post-call report - ⏳ PLANNED
**Objective**: One private report per person.
**Tasks**
1. Migration 006, report route, erase and export.
2. Build each report from that person's lines only.
3. Report card on the summary screen.

**Deliverables**: report for each person who agreed to captions.

## Technical Implementation Details

### Key Files
- ✅ `server/community.js` - profiles, blocks, reports, matching, signaling, TURN credentials.
- ✅ `src/lib/rtc.ts` - one call engine (`useCall`).
- ✅ `src/screens/CallLobby.tsx`, `src/screens/CallRoom.tsx`, `src/screens/parts/CallParts.tsx` - call pages and safety sheets.
- ✅ `src/lib/vad.ts` - Silero voice activity detection (`startVad`, line 167).
- ✅ `src/lib/voice.ts` - `MediaRecorder` use for the AI tutor (around lines 280-335).
- ✅ `server/ai/index.js` - `transcribe` (line 234) and `chat` (line 116).
- ✅ `server/usage.js` - global daily AI budget and per-account limits.
- ⏳ `server/callai.js` - captions, correction, report routes and caption memory.
- ⏳ `server/db/repos/calls.js` and migrations 005, 006.
- ⏳ `src/lib/callCaptions.ts` - cut speech, upload, hold caption lines.

### Implementation Patterns

Cut speech on the phone (⏳):
```ts
// Use only the local mic stream, never the remote stream.
// VadHandle has speech start and per-frame values; end-of-speech cutting is new code.
const vad = startVad(mic, { ctx: audioCtx(), onFrame: (prob, rms) => cutter.push(prob, rms) });
// cutter: join short sentences until about 10 s or a long pause, never longer than about 15 s,
// skip silence, send nothing while muted, stop when captions stop or the call ends.
```

Check consent on the server for every upload (⏳):
```js
const call = callFor_live(callId, req.user.mobile);          // new helper: a RUNNING call of this user
if (!call) return res.status(404).json({ error: 'NO_CALL' });
if (!call.cap?.a || !call.cap?.b) return res.status(403).json({ error: 'NO_CONSENT' });
```

TURN credentials:
- ✅ Today: coturn shared secret. The server signs `expiry:uid` with HMAC-SHA1, valid 1 hour (`server/community.js:769-776`).
- ⏳ Cloudflare TURN does NOT work with that HMAC method. The server must call Cloudflare's API with a TURN key ID and API token to get short-lived credentials. Check the current Cloudflare docs before coding. Cache the answer per user, and fall back to STUN only if the call fails.
- Keep the default ICE policy, so the relay is used only when a direct path fails.

### Important Notes
- `transcribe` has no model option. Changing `AI_PROVIDER_GROQ_STT_MODEL` would also change the AI tutor's model (default `whisper-large-v3`). Add a separate STT slot for calls.
- Do not use `daily('stt')` for captions. Its per-account limit (`DAILY_STT=60` in `.env.example`) is for the tutor and would run out in one call.
- The global `AI_DAILY_BUDGET_INR` should still include call costs. The price comments in `server/usage.js` use about ₹88 per dollar; this PRD uses ₹93.
- Turbo hears accents worse than the larger model (`.env.example` note). Test all 16 languages.
- Send the call language to speech to text.
- Never log caption text, audio or keys.
- Caption memory is lost on a server restart. Then no report is made; say so on screen.
- 18+ needs both `AGE_GATE` on and `MIN_AGE=18`. The code default for `MIN_AGE` is 13 (`server/age.js:32`). With the gate off, only a client tick is checked (`server/community.js:55`).
- Old apps must keep working. An old server answers an unknown frame with `error`, so send `captions` only after `start` carried `features.captions`.
- Test APKs are built with `build-debug-apk.ps1` only.

## Success Criteria
- [ ] Two users on different mobile networks can connect and talk.
- [ ] The relay is used only when a direct path fails.
- [ ] Captions are off at the start of every call.
- [ ] No audio is sent to the server before both users agree.
- [ ] When one user stops captions, uploads stop on both phones.
- [ ] No audio file is written to disk or database.
- [ ] Most captions appear within 5 seconds after a sentence ends (target to confirm in Phase 1).
- [ ] Each user sees only their own report.
- [ ] A used-up budget stops only that feature; the call goes on.
- [ ] A speech or AI failure never ends the call.
- [ ] Measured cost per call-minute with everything on is near ₹0.15.
- [ ] Report and block work the same as before.
- [ ] Only 18+ accounts can be matched.
- [ ] Account deletion removes the user's call reports.

## Troubleshooting Guide

### Call stays on "Connecting" and then fails
**Problem**: no audio path in 20 seconds. **Cause**: strict mobile network and no working TURN. **Solution**: check TURN settings and test with `bolo-app/deploy/turn/turn-test.html`. **Code Reference**: `src/lib/rtc.ts:102`, `server/community.js:769`

### "Profile incomplete" when searching
**Problem**: search is refused. **Cause**: no username or gender, or the account is not in the `18+` band. **Solution**: complete the profile and age question. **Code Reference**: `server/community.js:55-59`

### Captions are empty (⏳ expected case)
**Problem**: the user talks but nothing appears. **Cause**: muted, voice detection off on a slow phone, or no consent from the partner. **Solution**: show the reason on screen. **Code Reference**: `src/lib/vad.ts:22`

## Future Enhancements
- Video calls.
- Saved call history with transcripts.
- Group practice rooms.
- Correction shown automatically during the call.
- Opening to ages 13-17.
- Server-side moderation of live speech.

## Dependencies

### External Dependencies
- Groq - speech to text and text model. `GROQ_API_KEY`
- coturn ✅ - relay. `TURN_URLS`, `TURN_SECRET`
- Cloudflare TURN ⏳ (if chosen) - relay. Proposed: `CF_TURN_KEY_ID`, `CF_TURN_API_TOKEN`
- Google STUN ✅ - find the direct path.
- MySQL ⏳ - new counters and reports.
- Proposed budget settings ⏳: `CALL_CAPTIONS_ON`, `CALL_BUDGET_CAPTIONS_INR`, `CALL_BUDGET_TRANSLATE_INR`, `CALL_BUDGET_CORRECT_INR`, `CALL_BUDGET_REPORT_INR`
- Existing settings ✅: `CALL_MAX_MS` (30 minutes), `MATCH_ACCEPT_MS`, `MATCH_RELAX_MS`, `MATCH_LEVEL_RELAX_MS`, `AGE_GATE`, `MIN_AGE`

### Internal Dependencies
- `server/auth.js` - sign-in and rate limits.
- `server/age.js` - 18+ check.
- `server/ai/` - providers and fallback.
- `server/usage.js`, `server/ops.js` - budget and alerts.
- `server/erase.js` - account deletion.
- `server/consentlog.js` - existing consent log; the privacy text must cover captions.

## Risks and Mitigation

### Technical Risks
- **Risk (prove first)**: Android WebView may not let us record the mic track during a WebRTC call, or doing so may break call audio. **Mitigation**: Phase 1 test on real phones. The call already reads the mic with Web Audio for the level meter (`src/lib/rtc.ts:154`), but recording is not proven. A possible fallback is to build the audio clips from the VAD samples instead of `MediaRecorder`.
- **Risk**: the loudspeaker lets the partner's voice into the mic. **Mitigation**: keep echo cancellation on; test; suggest earphones.
- **Risk**: short clips cost more because of the 10-second minimum. **Mitigation**: join short sentences and meter billed seconds.
- **Risk**: weak accuracy in some of the 16 languages. **Mitigation**: test each; improve settings or model for weak ones. Do not remove languages.
- **Risk**: relay traffic costs money. **Mitigation**: fallback only; short-lived credentials; watch usage.
- **Risk**: a changed app uploads other audio as captions. **Mitigation**: consent check, size limit, rate limit, per-user minute cap.

### User Experience Risks
- **Risk**: captions arrive late. **Mitigation**: short clips; show "listening".
- **Risk**: users feel recorded. **Mitigation**: clear consent, visible badge, one tap to stop.
- **Risk**: one user says no. **Mitigation**: the call works the same; do not ask again in that call.
- **Risk**: a wrong caption or correction confuses a learner. **Mitigation**: mark them as AI and "may be wrong".

## Notes for AI Agents
When updating this PRD:
1. Update phase status markers as work progresses.
2. Add implementation details as code is written.
3. Mark success criteria when features work.
4. Add troubleshooting entries when bugs are found and fixed.
5. Keep all sections current; remove outdated information.
6. Cite code as filepath:line-number.
7. Update "Current Status" when needed.

## Current Status
**Last Updated**: 2026-12-07
**Current Phase**: Phase 1 (Phase 0 is built)
**Status**: ⏳ PLANNED
**Next Steps**: run the Android mic test, then choose the TURN provider.

**Open questions**
1. Can Android WebView record the mic during a call? Not tested.
2. TURN: coturn (already supported) or Cloudflare (new credential code)? Is any TURN running on the dev server today? What will relay traffic cost?
3. What is the daily budget in rupees for each feature?
4. Are captions, translation, correction and reports free, or limited by plan? What is the per-user daily cap?
5. How long are reports kept? They can quote the user's own sentences.
6. Should the report need its own consent, or is caption consent enough?
7. If a user reports a partner, may caption text be kept for review? Today's design keeps none.
8. Is Groq's data handling acceptable for the privacy notice (storage, location)?
