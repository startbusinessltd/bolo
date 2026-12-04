# FEAT-031: Goal tracks (job interview, English for work, IELTS speaking mock)

| | |
|---|---|
| **ID** | FEAT-031 |
| **Status** | Done (first release built on branch `phase4-growth`, 2026-12-04) |
| **Effort** | M (5-7 days) |
| **Priority** | High: Indian learners come with a concrete reason (an interview next week, a new job, IELTS). A track turns "practise English" into "get ready for X in 10 steps". |

## 1. In one minute
- Three tracks: **Job interview**, **English for work**, **IELTS speaking mock**.
- Each track is 5-7 short steps (Interview 7, English for work 7, IELTS 5 ending with the mock) built from what Bolo already has: role-play scenarios (`/scenario/:id`), companion talks (`/live?companion=..&topic=..`) and, for IELTS, a new 3-part speaking mock with an **estimated band**.
- A track page shows the steps, a progress ring and the next step. Steps tick on their own when the talk really happened (30 seconds or more, the same rule the server uses for XP).

## 2. The problem today
- Goals (`/goal`) only tune the tutor prompt; there is no path that says "do this next".
- Interview and work content exists but is scattered: scenarios `interview`, `salary`, `client`; companions Ada, Abhijeet (interviews), Veer, Sandeep (work).
- No IELTS practice at all.

## 3. What the user will see
1. Explore and Home get a "Goal tracks" card; `/tracks` lists the three tracks with progress.
2. `/track/interview`: steps such as "Tell me about yourself (Abhijeet)", "HR round (Ada)", "Mock interview (role-play)", "Salary talk (role-play)", each with a tick when done.
3. `/track/ielts`: practice steps plus **"Full speaking mock"** (`/track/ielts/mock`): Part 1 (4 short questions), Part 2 (a cue card, 1 minute to prepare, up to 2 minutes to speak), Part 3 (discussion). At the end: **estimated band** (for example 6.0, range 5.5-6.5) and the four criteria (fluency, vocabulary, grammar, pronunciation) with one tip each.
4. Honest note on the band: "An estimate from an AI practice mock. Not an official IELTS score. Bolo is not linked to IELTS."

## 4. How it works (explained simply)
**Analogy:** a gym programme card. The gym (Bolo) already has the machines (scenarios, companions); the card says which machine today and ticks it off.
- Static catalogue `src/lib/growth/tracks.ts` (steps point to existing scenario ids and companion topics; unit-checked so a step never points at a missing id).
- Progress is read from the learner's own talk history (`store.sessions`, already cloud-saved): a step is done when a session with the step's topic (or scenario) lasted at least 30 s. Ticks are also remembered on the phone per account (the history keeps only the newest 60 talks). No new server storage.
- IELTS mock: `src/screens/growth/IeltsMock.tsx` uses the existing voice loop (`useConversation`, examiner brief per part). At the end the transcript goes to `POST /api/track/band` (`server/growth/tracks.js`); the AI returns the four criteria (0-9 in halves); **the server** rounds the overall band (mean of four, IELTS-style rounding to the nearest half) and refuses to estimate when the learner said fewer than 60 words (`TOO_SHORT`). A failed AI call says so; it never invents a band.
- The mock is saved as a session (kind `scenario`, topic `IELTS speaking mock`) so XP and streak work as usual (the normal progress report).

| Item | Detail |
|---|---|
| Routes | `POST /api/track/band` (guarded like `/api/assess`: sign-in, minor consent, daily AI allowance `other`) |
| Limits | 20 band estimates per hour per account |
| Switch | Off by default. `TRACKS=1` (server) turns it on; the app reads `GET /api/growth` and hides the tracks and the mock when off (no separate app build flag) |

## 5. Decisions the OWNER must make (recommended answer built)
1. **"IELTS" in the app**: the name is used only to describe what is practised ("IELTS speaking mock"), with "not linked to IELTS" on the result. Ask a lawyer before using it in Play Store text or ads. Recommended: "IELTS-style speaking practice" in marketing.
2. **Free or Pro?** Built as free (no plan is enforced, FEAT-006). Recommended later: 1 free full mock a week, unlimited on Pro.
3. **Band shown as a single number or a range?** Built: number plus range (±0.5) because a 10-minute mock cannot be exact.
4. **More tracks** (bank exams, call centre, Spoken Hindi for workers)? Recommended next: "Customer support / BPO" and "Government job interview".

## 6. Milestones
| # | Milestone | Done when | Files |
|---|---|---|---|
| M1 | Track catalogue + progress rule + list and track pages | UI test ticks a step after a 30 s session | `src/lib/growth/tracks.ts`, `src/screens/growth/Tracks.tsx`, `Track.tsx` |
| M2 | IELTS mock screen | Three parts run with tap replies (stub AI) | `src/screens/growth/IeltsMock.tsx` |
| M3 | Band route | API test: rounding, TOO_SHORT, degraded, minor guard | `server/growth/tracks.js` |
| M4 | Entry cards (Home, Explore) | Card visible, 44 px targets | `Home.tsx`, `Explore.tsx` (one line each) |

## 7. First small step
M1 + M3 (done), then M2, M4 (done).

## 8. Test plan
- API: rounding table (6.25 -> 6.5, 6.75 -> 7.0, 5.1 -> 5.0), out-of-range criteria refused, < 60 words refused, AI failure = `degraded`.
- UI: list, track, mock at 360 px, light/dark, Hindi; progress ticks from a seeded session.
- Not verifiable here: how close the AI band is to a real examiner (needs 30+ real samples marked by a trained IELTS teacher; see open questions).

## 9. Risks and how to undo
- Band is wrong and a learner relies on it: range + honest note; calibrate with real samples before marketing it.
- Trademark complaint: rename to "IELTS-style" in one file (`tracks.ts`, phrase book).
- Undo: remove `TRACKS=1` (or set `TRACKS=0`).

## 10. Production checklist
- Security: band route needs sign-in, AI allowance; transcript capped (200 turns, 2000 chars each) like `/api/assess`; nothing stored on the server.
- Privacy: the transcript is sent to the AI provider as in every talk; not kept by Bolo's server.
- Cost: one AI call per mock (similar to `/api/analyze`).

## 11. How we will know it worked
- Track starts, steps done per week, track completion, D7 retention of track users vs others (events `track_step_done` and `mock_band` are NOT built in this first release; until then, watch talk topics in the session history).

## 12. Dependencies
- None to start. Better with FEAT-008 (real pronunciation scoring) for the pronunciation criterion.

## 13. Open questions
- Calibration: can the owner get 30 recorded mocks marked by an IELTS-trained teacher (paid, owner's yes needed)?
