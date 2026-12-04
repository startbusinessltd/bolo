# FEAT-007 Plan: age gate and minors policy (v1, 2026-12-04)

**Status:** Built, but switched off (`AGE_GATE=0`, 2026-12-04). M1 to M7 done.
To switch on: `app/server/DEPLOY.md`, section 10. Support steps: `app/server/OPS.md`, "Age gate".
**Legal review:** still pending; every limit can be changed through a setting.
**Brief:** [FEAT-007-age-gate-minors.md](FEAT-007-age-gate-minors.md).
**Switch:** `AGE_GATE` (default off; when off the app behaves as it does today).

**Policy, as recommended to the owner** (the owner had not picked an option; the thresholds are settings):

- 13 and over may use the app.
- 13 to 17 need a parent's OTP consent, then use minor safe mode.
- Under 13 are refused, and their data is erased.

## 1. The feature in short

- **The question:** one tap-only question for birth month and year.
- **The age group (band):** the server works it out and stores it; the phone never sends it.
- **Under 13:** a friendly refusal, then the account is erased.
- **13 to 17:** the app is locked until a parent consents with an OTP sent to the parent's own phone. After that, minor safe mode is enforced on the server:
  - no calls with strangers;
  - no leaderboard and no public username;
  - no analytics;
  - a safer tutor prompt.
- **Admin:** sees counts only, never a list of minors.

## 2. Decisions

| # | Decision | Undo |
|---|---|---|
| D1 | The age limits are settings: `AGE_MIN_YEARS=13` and `AGE_ADULT_YEARS=18`. The band is worked out again each time it is read, so a teen becomes an adult automatically on their 18th birthday. It only ever moves up. | Change the setting |
| D2 | We store only the birth year and month (no day), plus `band`, `at` and `by: self\|admin`. This lives in the users record, not in the cloud document. | Admin reset |
| D3 | A birthday counts from the month after the birth month. Someone may become an adult up to one month late, but never early. | One function |
| D4 | Under 13: nothing is kept. The account is erased through the normal delete path. Whether to add a lock on the phone number is a question for the lawyer. | — |
| D5 | Teen consent is an OTP sent to a parent mobile that is different from the child's. We store only a keyed fingerprint of the parent's number, plus `at` and `version`. One parent can consent for at most `AGE_PARENT_MAX_CHILDREN=5` children. | Admin reset |
| D6 | Safe mode is enforced in the server routes; the app screens only explain it. | `AGE_GATE=0` |
| D7 | When the switch is on, the band replaces the old `adult` tick. An `adult` value sent by a client is ignored. | `AGE_GATE=0` |
| D8 | Existing accounts are asked at their next app open. Until they answer, calls stay off. Setting `AGE_REQUIRE_KNOWN=1` also blocks the tutor until they answer; turn it on only after a forced update. | Setting |
| D9 | Admin gets counts by band, plus a reset action that is written to the audit log. | — |
| D10 | The code is split into `server/age.js` (the rules), `server/ageroutes.js` (routes and guard) and `server/consent.js` (parent OTP). | — |

## 3. Contract

**Routes.** When the switch is off, all of these answer 404.

| Route | Who | Limit | Body | 200 | Errors |
|---|---|---|---|---|---|
| `POST /api/me/age` | signed in | 5/h | `{year, month 1-12}` | `{age: AgeInfo}`, or under 13: `{band:'under13', erased:true}` | `400 BAD_DATE`, `409 ALREADY_SET`, `429`, `500 SERVER` (erase failed; the account stays `AGE_BLOCKED`; send again to retry) |
| `POST /api/me/consent/send` | signed in, 13-17, no consent yet | per child: 30 s gap, 3 per 15 min, 6 per day; per parent: 5 per day; per IP: 30 per hour | `{parentMobile}` | `{ok, resendIn, devCode?}` | `400 BAD_NUMBER/SAME_NUMBER`, `409 NOT_NEEDED/PARENT_LIMIT`, `429 TOO_MANY`, `502/503 SMS_FAILED` |
| `POST /api/me/consent/verify` | same | 10 per 15 min | `{code, textVersion}` | `{age}` | `400 EXPIRED/WRONG_CODE`, `429` after 5 tries, `409 NOT_NEEDED/CONSENT_TEXT_OLD` |
| `GET /api/admin/age` | admin key | — | — | `{gate, counts:{'18+','13-17',unknown}, consent:{given,pending}}` | 401 |
| `POST /api/admin/age/reset` | admin key | — | `{mobile}` | `{ok}` (audit log with the number masked) | 400, 404 |

**Consent codes:**

- 6 digits, valid for 5 minutes, 5 tries.
- Kept in memory only, stored as an HMAC.
- Every code sent writes an anonymous `consent_sms` event, so the SMS cost can be counted.

**Guard (server).** These routes are blocked when consent is still needed:

- `/api/chat`, `/api/chat/stream`, `/api/stt`, `/api/tts`
- `/api/assess`, `/api/analyze`, `/api/explain`, `/api/generate`
- `POST /api/plan/*`, `POST /api/progress/*`
- `PUT /api/me/data`, `POST /api/me`
- `/api/blocks*`, `/api/reports`, `/api/calls/feedback`, `/api/rtc/config`
- `/api/course/*` (FEAT-021)

Which error the guard answers:

| Situation | Answer |
|---|---|
| 13-17 without consent | `403 CONSENT_REQUIRED` |
| Stored as `under13` (erase not finished) | `403 AGE_BLOCKED` |
| No band and `AGE_REQUIRE_KNOWN=1` | `403 AGE_REQUIRED` |

Always allowed:

- `/api/auth/*` and `GET /api/me`
- the age and consent routes
- account export and delete
- `/api/log`, `/api/health`
- events opt-out
- GET requests that only read

**Data:**

- `users[m].age = {band, y, m, at, by}`
- `users[m].consent = {parentMobileHash, at, version}`
- `AgeInfo = {needed, band:''|'13-17'|'18+', consent:'not_needed'|'required'|'given', consentAt?}`
- `/api/me` gets an `age` field only when the switch is on. Then `adult` and `callReady` come from the band.
- For minors, `POST /api/me` drops the username and sets `onLeaderboard` to false.
- The data export includes the age and the consent; the parent's number appears only as a fingerprint.
- `erase.js` gets `['consent', eraseConsent]`.

**Settings:**

- `AGE_GATE=0`
- `AGE_MIN_YEARS=13`
- `AGE_ADULT_YEARS=18`
- `AGE_REQUIRE_KNOWN=0`
- `AGE_CONSENT_VERSION=2026-12-v1`
- `AGE_PARENT_MAX_CHILDREN=5`
- `FAST2SMS_CONSENT_MESSAGE_ID`
- `BOLO_TEST_CONSENT_TTL_MS` (test only)

**On the phone:**

- Fields kept in `bolo-v1` (not in the cloud document, cleared at sign-out): `ageGate`, `ageBand`, `ageNeeded`, `consentNeeded`.
- If `/api/me` has no `age` field, the app behaves as it does today.

## 4. Milestones and how they fit with FEAT-021 (one writer per file)

| # | Milestone | Owns | After |
|---|---|---|---|
| M1 | Server foundation: switch, band, guard, under-13 erase, tutor line for minors, admin API | `server/age.js`, `server/ageroutes.js`, `server/consent.js` (stub), `server/auth.js`, `server/account.js`, `server/erase.js`, **`server/index.js`**, `server/voice-stream.js`, `.env.example`, `qa/v7-age.mjs` | — |
| M2 | Parent consent on the server | `server/consent.js`, `qa/v7-consent.mjs` | M1 |
| M3 | Minor safe mode on the server | `server/community.js`, `server/progress.js`, `server/events.js`, `qa/v7-minors.mjs` | M1 |
| M4 | App data layer and routing | **`src/lib/store.ts`**, `src/lib/api.ts`, `src/lib/age.ts`, **`src/App.tsx`**, `src/screens/Login.tsx` | — |
| M5 | Age and consent screens, wording | `AgeCheck.tsx`, `ParentConsent.tsx`, `locales/en.ts`, `locales/hi.ts`, `qa/v6-i18n-baseline.json` | M4 |
| M6 | Changes to existing screens | `Identity.tsx`, `CallLobby.tsx`, `Leaderboard.tsx`, `Profile.tsx`, `Privacy.tsx` | M5 |
| M7 | Admin card, docs, full re-test | `server/adminui.js`, `CHANGELOG.md`, `server/DEPLOY.md`, `docs/CODE-MAP.md` | all |

**Order when building both features:**

1. FEAT-007 M1 and M4 run together with FEAT-021 M1+M2 (course content).
2. Then FEAT-007 M2 and M3, FEAT-021 M3 (server, after `index.js` is free) and FEAT-021 M4 (store, after `store.ts` is free).
3. Then FEAT-007 M5 and FEAT-021 M5 (needs `api.ts`), then FEAT-007 M6 and FEAT-021 M6 (after `locales` and `App.tsx` are free).
4. Last: FEAT-021 M7 and M8, then FEAT-007 M7 and FEAT-021 M9.

## 5. Tests

Each script uses its own port and a fresh temp `DATA_DIR`:

| Script | Port(s) |
|---|---|
| `qa/v7-age.mjs` | 8875 |
| `qa/v7-consent.mjs` | 8876 |
| `qa/v7-minors.mjs` | 8877 |
| `qa/v7-age-ui.mjs` | 8878 (API) and 8879 (Vite) |

The full list of checks is in the planning agent's report; these are summarised in each milestone prompt.

**Cannot be verified here:**

- real SMS delivery and DLT approval of the consent template;
- whether an OTP counts as "verifiable" consent under DPDP, and Google Play's Families rules (lawyer, Play Console);
- the Hindi wording;
- TalkBack;
- the live server.

## 6. Risks

1. Lying about age is easy. This lowers the risk; it does not remove it.
2. Mis-taps:
   - Under 13: signing up again works.
   - 13-17 vs 18+: fixed with an admin reset.
3. Deleting the account and signing up again lets someone change their age. A lock on the number is a decision for the lawyer.
4. The consent SMS uses the sign-in template until its own DLT template is approved.
5. Old app builds never show the age question. The fix is `AGE_REQUIRE_KNOWN=1` together with a forced update.
6. When the switch is turned on, people without a band cannot call until they answer.
7. A parent cannot withdraw consent in the app yet; for now it goes through support or delete. This needs a follow-up.
