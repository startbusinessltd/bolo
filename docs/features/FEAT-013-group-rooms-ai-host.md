# FEAT-013: Group rooms with an AI host

| | |
|---|---|
| **ID** | FEAT-013 |
| **Status** | Not started |
| **Effort** | L (about 20-30 working days; a text-and-turn-taking prototype with 2 humans plus the AI in about 8 days) |
| **Priority** | Late. A strong differentiator on top of Bolo Connect, but it needs streaming voice, a TURN server, solid moderation and a minors policy first. |

## 1. In one minute
- Bolo Connect today matches two strangers for a moderated one-to-one voice call.
- A group room puts 3-4 learners together with an AI host who starts topics, gives everyone a turn, and gently corrects.
- Users care: group practice is less scary than one-to-one with a stranger, and shy people can listen first.
- The business cares: rooms are social and sticky; with an AI host the room is never awkward or empty. It is also the biggest safety and cost surface in the app.

## 2. The problem today
- `server/community.js` (750 lines) does 1-to-1 matching only: a queue, a `matches` map, WebSocket frames `find`, `cancel`, `accept`, `reject`, `signal`, `end`, `next` (verified in the `case` list), a 15 s accept timer (`MATCH_ACCEPT_MS`), calls up to `CALL_MAX_MS` = 30 minutes, `FIND_MAX` = 30 searches per 10 minutes, `MAX_SOCKS` = 2 sockets per account, `MAX_FRAME` = 16 KB, at most 5,000 sockets.
- `src/lib/rtc.ts` (491 lines) makes a direct WebRTC peer connection between two phones; audio goes phone to phone. `GET /api/rtc/config` gives STUN and, if `TURN_URLS` and `TURN_SECRET` are set, one-hour TURN credentials. **No TURN server is installed yet** (report risk #6).
- Moderation: report, block, 24 h hold for "seems under 18", pause/ban/lift in the admin (all tested between two real accounts). It is designed for two people.
- The AI tutor never joins a human call. The report says "Different" for the plan's "2-4 voice rooms with an AI moderator".
- Adults only today: `callReady()` needs `adult` (see FEAT-007).

## 3. What the user will see
Before: tap "Find a partner", a 1-to-1 call.
After:
1. In the Community tab: "Join a room: Daily chat, Interview practice, Travel talk".
2. A room screen with 3-4 avatars (usernames only), a speaking ring around who talks, and the AI host as one of them ("Kai, host").
3. The host starts: "Today, let us talk about your favourite food. Priya, you first." It keeps turns fair and gives a short correction card at the end, not in the middle.
4. Report and Leave buttons always visible; the host tells people to be kind and ends the room on abuse.

```
 (Priya)  (Arjun)   (you)
      [ Kai - host ]
 "Arjun, what did you eat today?"
 [Mute] [Report] [Leave]
```

## 4. How it works (explained simply)
**Analogy:** a dinner table with a polite host who passes the conversation around. For a table of four, everyone can hear everyone; the host listens to all and speaks when needed.

**Technical shape**
- Media: for 3-4 people, direct phone-to-phone WebRTC "mesh" means each phone sends audio to 2-3 others (general knowledge: workable for audio-only up to about 4, costly on weak phones). The AI host needs the room audio on the server, so a **media server (SFU)** that also feeds the AI is the cleaner design (LiveKit or similar; decision 1). A server-side host is a participant that receives mixed or per-speaker audio, runs streaming speech-to-text, decides when to speak, and publishes TTS audio.
- Signalling: extend `community.js` with `room` frames (`room_join`, `room_leave`, `room_state`) and a room object (members, host state, topic, start time). Keep it separate from the 1-to-1 `matches` map so the tested 1-to-1 path is not touched.
- AI host: uses the voice gateway from FEAT-001 (streaming) and the provider layer from FEAT-019. A **turn manager** (code, not AI) decides who is next; the model only writes the host's sentence.
- Safety: a text-level moderator reads the transcript stream (speech-to-text) and flags abuse; room auto-ends on repeated flags; the existing report path and admin queue are reused with a `roomId`.
- Capacity: start with 20 simultaneous rooms (guess), each costing speech-to-text per speaker plus model plus TTS.

| Item | Detail |
|---|---|
| New route/frames | WebSocket frames `room_list`, `room_join`, `room_leave`, `room_state`; HTTP `GET /api/rooms` for the list |
| Fields | room: `id`, `topic`, `level`, `members[]` (uid only), `max` (4), `startedAt` |
| Limits | 4 people; 20 minutes per room (suggest; the 1-to-1 limit is 30); 1 room per account; join rate like `FIND_MAX` |
| Cost driver | host AI minutes (guess: like one tutor talk per room, shared by 3 learners) |

## 5. Decisions the OWNER must make
1. **Media design:** build on an SFU such as LiveKit (cost, one more server to run; general knowledge, not verified) or mesh with the AI as a server peer. Recommended: SFU if rooms are a core bet; mesh only for a 2-human prototype.
2. **Humans in the room, or AI-only practice rooms first?** Recommended: start with **AI-only group simulation** (host + 2 AI classmates + you) to learn the format with no stranger risk; then add humans.
3. **Age and safety:** adults only at first (FEAT-007). Who reviews reports? Recommended: name a moderation owner before launch (report risk #7).
4. **Free or paid?** Rooms cost more per minute. Recommended: limited free rooms per week, paid beyond (FEAT-006).
5. **Recording and transcripts:** none stored, except flagged moments for review? Recommended: no recording; keep only flag metadata. Needs legal input.

## 6. Milestones
| # | Milestone | Done when | Files | First release? |
|---|---|---|---|---|
| M1 | Design note + safety plan + moderation owner named (no code) | Owner signs it | `docs/` | No |
| M2 | AI-only room: you plus a host and two AI classmates (text-driven turn manager, voice via FEAT-001) | A solo user has a 5-minute room conversation | new `server/rooms.js`, `src/screens/Room.tsx`, `src/App.tsx` | **Yes: first release (solo, safe)** |
| M3 | Room list, join, leave over the existing socket (no media yet) | Two test accounts see each other in a room | `server/community.js`, `src/lib/rtc.ts` (state only) | No |
| M4 | Audio for 2 humans + AI host over an SFU | Both humans hear each other and the host | SFU config, `server/rooms.js`, `DEPLOY.md` | No |
| M5 | Turn manager, host prompts, end-of-room correction cards | Everyone gets a fair turn in a 5-minute test | `server/rooms.js`, `server/index.js` | No |
| M6 | Safety: live abuse check, auto-end, report with `roomId`, admin queue | A test abuse phrase ends the room and creates a case | `server/moderation.js`, `server/rooms.js`, `adminui.js` | No |

## 7. The first small step (one week)
- Write the design note and run the M2 prototype as a script: one user, host and two AI classmates talking through text, to test whether the format is fun before building media.

## 8. Test plan
- Two-browser-context method used in the report for Bolo Connect; extend to 3-4 contexts.
- Turn manager unit tests (fair order, silent member skipped, leave mid-room).
- Abuse tests with a canned list; report flow end to end.
- Cannot be verified here: audio quality on mobile data (needs TURN and real phones), AI host quality, SFU load, real strangers' behaviour.

## 9. Risks and how to undo
- Abuse and harassment risk rises with group size: adults only, report always visible, auto-end, ban tools.
- Cost per room minute: caps per account per day; room limit; feature flag `rooms_on`.
- Complexity: keep 1-to-1 untouched; rooms live in a separate module.
- Rollback: flag off hides the Community "Rooms" entry; running rooms end cleanly like `shutdown()` does for calls.

## 10. Production checklist
- Security: auth on every room frame, room ids unguessable, per-room membership checked on every message; frames rate limited.
- Privacy/DPDP: usernames only (no phone numbers, as today); no recording; consent text on joining; export and deletion include room reports.
- Cost: SFU hosting + speech and model per room; a daily spend alert (FEAT-020).
- Performance: load test 20 rooms x 4 people; CPU on the media server.
- Accessibility: visible speaker indicator not only by colour; captions toggle (host sentences at least).
- Failure paths: host AI down -> room continues as a plain call with a notice; a member drops -> the room continues; TURN failure -> clear message.

## 11. How we will know it worked
- Metrics: rooms started, average members, completion rate, repeat room use in 7 days, reports per 1,000 room minutes.
- Admin panel: **not available yet** (needs FEAT-003 events and a Rooms card). Reports already show in the Reports tab.

## 12. Dependencies
- Needs first: FEAT-001 (streaming voice), FEAT-019 (provider layer), FEAT-020 (TURN, monitoring), FEAT-007 (age policy), FEAT-003 (events). FEAT-002 (MySQL) helps: room history, `reports.room_id` and room-level safety flags fit as tables; live room state stays in memory.

## 13. Open questions
- Does the Mithi box have capacity for many simultaneous host voices?
- Is a room "host" voice a single companion or chosen by the room?
- Can the existing moderation hold and strike rules apply to room reports unchanged?
