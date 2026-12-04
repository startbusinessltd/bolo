# FEAT-032: Friends, shared streaks and a weekly joint quest

| | |
|---|---|
| **ID** | FEAT-032 |
| **Status** | Done (first release built on branch `phase4-growth`, 2026-12-04). Builds the "friends" part of FEAT-017. |
| **Effort** | M (6-8 days) |
| **Priority** | High: practising with a friend is a strong habit loop (owner research: +22% daily completion with friend streaks at a large app). |

## 1. In one minute
- Add a friend **without typing**: share your invite link (WhatsApp etc.) or show your **QR code**; the friend taps the link or scans the QR with the phone camera, and taps **Accept**.
- Each pair of friends has a **shared streak**: days in a row on which **both** practised.
- Each pair gets a **weekly joint quest**: "Practise together on 4 days this week" and "Earn 300 XP together"; progress bar for both.
- Friends see only: public name (or "Bolo friend"), avatar, own streak, week XP, shared streak, quest. No chat, no calls, no phone numbers.

## 2. The problem today
- No friends at all (FEAT-017 lists it as not started). `server/community.js` has blocks and public `uid`s, `server/progress.js` has streaks and daily XP.

## 3. What the user will see
1. `/friends`: my friends with shared-streak flames, the weekly quest per friend, buttons **Invite** (share sheet) and **My QR**.
2. Opening an invite (`/f/<code>`, from the link or QR): "Ravi wants to practise with you" + avatar, **Accept** / **Not now**.
3. Friend row actions: **Remove** and **Block** (each with a confirm step). Remove cancels the remover's open links and the removed person can never re-add on their own (only the remover can, by accepting the other's link). Block also puts them on the community block list. A block made in Community counts the same.
4. Home card: "Shared streak with Ravi: 5 days. Practise today to keep it."

## 4. How it works (explained simply)
**Analogy:** a gym buddy card. You hand your buddy a card (the link); once they sign it, the gym keeps one shared attendance sheet for the two of you.
- New `server/growth/friends.js` (`friends.json`): `invites` (code -> owner, expiry 7 days, max 5 open), `pairs` (`a|b` -> since, shared streak, last shared day, quests done).
- Shared streak: worked out from both accounts' daily XP (`progress.js` keeps 20 days of `daily`) and updated whenever either friend earns XP (a tiny listener hook in `progress.js`) or opens the list. A day counts when both earned XP that India day. Missing yesterday breaks it (no freezes for shared streaks in v1).
- Weekly quest (Monday-Sunday, India time): days both practised (goal 4) and XP together (goal 300). Shown as done when reached; done quests are counted per pair. **No reward yet** (owner decision 2).
- Deep link: `https://<server>/f/<code>` opens the app (Android intent filter for `/f/`); without the app the page says how to get Bolo. QR is drawn on the phone (no service).

### Safety rules (FEAT-007; enforced on the server)
| Who | May be friends with |
|---|---|
| Adult (18+, or gate off) | Adults. Never a 13-17 account, unless they are that teen's consenting parent (the parent's number matches the consent record's fingerprint). |
| 13-17 with parent consent | Other 13-17 accounts with consent, and their own consenting parent. |
| 13-17 without consent, under 13, age unknown with the gate on | Nobody (403 `CONSENT_REQUIRED` / `AGE_REQUIRED` / `FRIENDS_AGE`). |
- A minor's invite preview never shows a username (minors have none): it shows "A Bolo learner". Friends of a minor see "Bolo friend".
- Blocks always win: a block in either direction hides and removes the pair; a blocked person cannot accept an invite.
- An account whose age is not answered yet (gate on) has no friends routes at all (403 `FRIENDS_AGE`; the app asks the age first).
- A banned or suspended community account cannot add or be added (`UNAVAILABLE`).
- When an account becomes 13-17 later (age answered after friendships were made), pairs that break these rules are removed on the next read.

| Item | Detail |
|---|---|
| Routes | `POST /api/friends/invite`, `GET /api/friends/invite/:code`, `POST /api/friends/accept`, `GET /api/friends`, `POST /api/friends/remove` |
| Limits | 100 friends; 5 open invites; invite 20/day; accept 20/hour; preview 60/hour |
| Switch | Off by default. `FRIENDS=1` turns it on, and only together with `AGE_GATE=1` (without the age gate there is no minor protection: friends stay off and the server logs one line at start). Unset or `0` = every route 404 and the app hides the screens |
| Deletion | eraser in `server/erase.js`: pairs and invites of the account go |

## 5. Decisions the OWNER must make (recommended answer built)
1. **Minors**: built as above (teens with consent only with other consenting teens and their own parent). Alternative: no friends for 13-17 at all.
2. **Quest reward**: built with no reward (honest, no XP inflation). Recommended next: +1 streak freeze each for a finished quest (max 2 held, already the freeze cap).
3. **Shared-streak freeze**: none in v1.
4. **Domain links**: `/f/` must be passed to the API by nginx, and Android App Links need `/.well-known/assetlinks.json` with the release key's SHA-256 on the domain (owner/deploy task). Until then the link opens a chooser or the web page.
5. **Contact-book matching**: not built and not recommended (privacy).

## 6. Milestones
| # | Milestone | Done when | Files |
|---|---|---|---|
| M1 | Server: invites, accept, list, remove, safety rules, erase | `qa/v8-growth-api.mjs` friends part passes | `server/growth/friends.js`, `server/progress.js` hook, `server/erase.js` |
| M2 | Shared streak + weekly quest | API test with seeded days | same |
| M3 | Screens: friends list, invite (share/QR), accept | `qa/v8-growth-ui.mjs` friends part at 360 px | `src/screens/growth/Friends.tsx`, `FriendInvite.tsx`, `src/lib/growth/qr.ts` |
| M4 | Deep link `/f/` (web route, Android intent, app URL listener), Home card | Opening `/f/<code>` signed in shows the accept card | `App.tsx`, `AndroidManifest.xml`, `src/lib/growth/links.ts` |

## 8. Test plan
- Two and three accounts through the real routes: accept, self-invite refused, expired/used code, block ends it, minor-adult refused, teen-teen with consent allowed, parent-teen allowed, list shows no mobile.
- Shared streak across India midnight with a fake clock (progress `dayOf`).
- Not verifiable here: Android App Links verification on a real device.

## 9. Risks and how to undo
- Adults contacting minors: no messaging exists; minor rules on the server; reports still go to moderation.
- Spam invites: limits above; invites expire.
- Undo: remove `FRIENDS=1` (or set `FRIENDS=0`); data kept.

## 10. Production checklist
- No phone numbers, real names or last-seen times are ever returned. Codes: 10 random characters.
- DPDP: friendship data erased with the account; included in the data export (follow-up in `account.js`).

## 11. How we will know it worked
- Invites sent, invite accept rate, share of active users with 1+ friend, D7/D30 retention with vs without a friend, quest completion.

## 12. Dependencies
- FEAT-007 (built). FEAT-002 later (move `friends.json` to MySQL tables `friend_pairs`, `friend_invites`).
