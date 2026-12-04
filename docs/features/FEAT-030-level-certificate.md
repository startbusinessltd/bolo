# FEAT-030: Level certificate (shareable Bolo speaking level)

| | |
|---|---|
| **ID** | FEAT-030 |
| **Status** | Done (first release built on branch `phase4-growth`, 2026-12-04) |
| **Effort** | S (3-4 days) |
| **Priority** | High: the cheapest growth loop. A learner shares a good-looking level card on WhatsApp/LinkedIn and friends ask "what app is this?" |

## 1. In one minute
- After the 90-second level check, the learner gets a **Bolo level certificate**: CEFR level (A1-C2), a finer **Bolo score 10-160**, the five skill scores, the date and a short certificate ID.
- One tap shares it as an image to WhatsApp, LinkedIn, Instagram (Android share sheet). One more tap adds it to the LinkedIn profile (LinkedIn's own "Add licence or certification" form, filled for them).
- Anyone can check a certificate at `https://<server>/c/<ID>` (level, score, language, date; never the name or number).
- Honest note on the card and the check page: "Bolo practice level from a short AI speaking check. Not an official exam or CEFR certificate."

## 2. The problem today
- `src/screens/LearningDna.tsx` shows the level, range, confidence and skills, but nothing can be shared or kept.
- The level lives only on the phone (`store.ts` `dna`), so the phone could show any level; a shareable proof must come from the server.
- `/api/assess` (`server/index.js`) works out the level but does not remember it.

## 3. What the user will see
0. 13-17 accounts see no "Add to LinkedIn" button (LinkedIn is for 16+); sharing the picture and the check link stay.
1. Level result screen (`/dna`) gets a button **"Get my shareable certificate"** and Home gets a certificate tile (built on Home instead of Progress: Home is seen every day).
2. `/certificate`: the card image (portrait 1080x1350), the honest note, buttons **Share**, **Add to LinkedIn**, **Check link**.
3. A new level check later gives a new certificate (the newest one is shown; old IDs still verify, marked "a newer level exists").
```
 BOLO · SPEAKING LEVEL
 Asha Verma
 [ B1 ]  Independent speaker
 Bolo score 72 / 160 · English
 Speaking 70 · Listening 66 · Grammar 61 · Words 68 · Accent 64
 4 Dec 2026 · ID K7M2-QX9D · bolo.bsoft.ltd/c/K7M2QX9D
 Practice level from a short AI speaking check. Not an official exam.
```

## 4. How it works (explained simply)
**Analogy:** a school report card stamped by the school office. The phone cannot stamp it; the server keeps the original and anyone can ask the office "is this real?".
- `server/index.js` `/api/assess` hands each real result (not degraded, at least 3 learner answers) to `noteAssessment()` in the new `server/growth/cert.js`, which keeps the newest result per account (`certs.json`).
- `POST /api/cert/issue` makes a certificate **from the server's own stored result** (never from numbers the phone sends): ID = 8 random characters (no 0/O/1/I), score worked out on the server.
- Score: each CEFR step is a band of 25 points: A1 10-34, A2 35-59, B1 60-84, B2 85-109, C1 110-134, C2 135-160. Inside a band the average of the five skill scores moves it up. "B1+" never scores below the middle of B1.
- `GET /api/cert` the learner's newest certificate; `GET /c/:id` a small public HTML check page (no login, `noindex`), `GET /api/cert/check/:id` the same as JSON.
- The image is drawn on the phone with a `<canvas>` (no paid image service), then shared through a small native plugin in the app (`BoloSharePlugin.java`: the Android share sheet via the existing FileProvider, no new package) on Android, the Web Share API on the web, or downloaded.
- Account deletion removes the stored result and every certificate (eraser in `server/erase.js`), so old links stop working.

| Item | Detail |
|---|---|
| Routes | `POST /api/cert/issue`, `GET /api/cert`, `GET /api/cert/check/:id`, `GET /c/:id` |
| Limits | issue 10 per hour; one stored result per account; at most 20 certificates per account (oldest dropped) |
| Minors (FEAT-007) | a 13-17 account without consent is refused like other guarded routes; the check page never shows a name for anyone |
| Switch | Off by default. `CERTS=1` turns it on; unset or `0` = every route 404 and the app hides the tile and button |

## 5. Decisions the OWNER must make (recommended answer built)
1. **Name on the card?** Recommended and built: the learner's own name from sign-up on the image only; never on the public check page.
2. **Public check page?** Recommended and built: yes, level/score/language/date only, not indexed by search engines.
3. **Disclaimer wording** (legal): built as above. Ask a lawyer if you want to say "CEFR" on the card at all (it is a public framework, but we only estimate it).
4. **Design**: drawn in code with Bolo colours. A designer version later? No image-generation service was used.
5. **Domain for links**: built with the server's own address (`PUBLIC_URL`, default `https://bolo.bsoft.ltd`). The production nginx must pass `/c/` to the API (one line, `DEPLOY` step).

## 6. Milestones
| # | Milestone | Done when | Files |
|---|---|---|---|
| M1 | Server: keep the assessed result, issue, check, erase | `qa/v8-growth-api.mjs` certificate part passes | `server/growth/cert.js`, `server/index.js`, `server/erase.js` |
| M2 | Screen + card image + share + LinkedIn | `qa/v8-growth-ui.mjs` certificate part passes at 360 px | `src/screens/growth/Certificate.tsx`, `src/lib/growth/certImage.ts`, `src/lib/growth/share.ts` |
| M3 | Entry buttons (Level result, Home tile) | Tile visible only with a measured level | `LearningDna.tsx`, `Home.tsx` (one line each), `GrowthCards.tsx` |

## 7. First small step
M1, then M2 (done).

## 8. Test plan
- API: issue without an assessment = 409 `NO_LEVEL`; a faked level in the body is ignored; score bands; check page shows no name or number; delete account = 404 on the check.
- UI (headless Edge, 360 px): card renders, Share falls back to download on desktop, LinkedIn link has the right fields, Hindi text present.
- Not verifiable here: the real Android share sheet (needs a device), LinkedIn's form behaviour.

## 9. Risks and how to undo
- People present it as an official certificate: honest note on the image itself (cannot be cropped without cutting the ID line) and on the check page.
- Level inflation by retaking until lucky: newest result wins; the check page says the date; optional limit (one new certificate per 7 days) is an owner choice (not built).
- Undo: remove `CERTS=1` (or set `CERTS=0`). Certificates already made stay stored; their check links answer 404 while off.

## 10. Production checklist
- Security: IDs are random (40 bits); check route rate-limited 60/min per IP; no PII on the public page.
- Privacy/DPDP: stored = level, skills, score, date, language, ID. Erased with the account; included in data export? (follow-up: add to `account.js` export).
- Cost: none (no image service). Accessibility: the image has an alt text and the same facts as text on screen.

## 11. How we will know it worked
- Events to add with FEAT-003: `cert_issued`, `cert_shared`; check-page visits per certificate (server log). Target: 15% of learners who finish the level check share a certificate.

## 12. Dependencies
- FEAT-007 (minor rules), FEAT-002 later (move `certs.json` to MySQL with the other stores).

## 13. Open questions
- Should a certificate need a longer check (for example 3 minutes) to be shareable? Today: the normal 90-second check with at least 3 answers.
