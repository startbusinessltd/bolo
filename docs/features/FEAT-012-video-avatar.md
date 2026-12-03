# FEAT-012: Video / animated avatar for Kai

| | |
|---|---|
| **ID** | FEAT-012 |
| **Status** | Not started |
| **Effort** | L (about 15-25 working days for a good result; a simple lip-sync version in about 4-6 days) |
| **Priority** | Later. A "look at the screen" wow, but it adds cost and risk. Do the voice (FEAT-001) first; an avatar on a slow voice looks worse, not better. |

## 1. In one minute
- Today Kai is a still photo with a glowing ring that pulses with the voice.
- We will make Kai's face move: mouth, blinks, small head moves, matching what Kai says.
- Users care: it feels like a video call with a friend, and non-readers follow lips.
- The business cares: a visible face is a share-worthy moment, but real-time video avatars can be expensive and, if wrong, uncanny.

## 2. The problem today
- Companions have `image: /img/companions/<id>.jpg` (`Companion` in `src/lib/data.ts`; 13 companions per the report; folder `public/img/companions/`).
- `src/components/Orb.tsx` draws the photo with an animated ring. The ring uses `outLevel` (a framer-motion `motionValue` 0..1 set in `playWav()` in `src/lib/voice.ts` from an `AnalyserNode`) and `micLevel` for the listener.
- The report: "Video avatar: Missing (photo with animated ring)". Suggested first step: lip-sync the photo from audio level (`outLevel` exists).
- There is no video, canvas or WebGL code for faces in `app/src` (not verified for every file; searched names suggest none).
- Voice comes from Mithi WAV pieces; there is no viseme (mouth-shape) data from the TTS (the Mithi API doc `TTS-API.md` lists audio and timing headers only).
- Performance: Android WebView on low-end phones; the app already needs 490-535 KB for first load on Fast 4G.

## 3. What the user will see
Before: a photo with a pulsing ring.
After (in steps):
1. Version A: the photo "breathes", blinks, and the mouth region opens and closes with loudness.
2. Version B: a stylised 2D character per companion (not a photo) with mouth shapes and emotions (smile, think, surprise).
3. Version C (later): realistic generated video. Not recommended now.

```
[ Kai ]   (blinks every 3-5 s, mouth opens with the voice level,
           head tilts when asking a question)
```
Reduce-motion users get the still photo (the app honours reduce motion already).

## 4. How it works (explained simply)
**Analogy:** a puppet. The voice is the puppeteer pulling strings: loud means open mouth, a question means a tilt of the head.

**Technical shape**
- Version A (2D layers): split each companion into a face base and a mouth overlay; animate with CSS/Canvas using `outLevel` for the mouth opening. Blink on a timer. No server change.
- Version B (rig): a small animation player (Lottie, Rive or a custom Canvas, a choice for decision 2) with mouth shapes (visemes). Visemes can be guessed from audio loudness and spectrum on the phone (cheap) or provided by the TTS server (better; needs Mithi support: unknown).
- Emotion cue: the tutor reply could include `mood: 'warm'|'curious'|'cheer'` (one more field in `/api/chat`, cleaned server-side); the avatar picks a pose.
- Performance rule: 30 fps max, pause when the screen is hidden, fall back to the photo on slow devices (measure frame time at start).
- Assets: one rig per companion (13 now); budget about 100-300 KB each (guess), lazy loaded.

| Item | Detail |
|---|---|
| New files | `src/components/Avatar.tsx`, `src/lib/lipsync.ts`, assets under `public/img/avatars/` |
| Input signals | `outLevel` (exists), optional `viseme` stream, optional `mood` field |
| Server | optional `mood` in `/api/chat` (cleaned like `cleanCorrection`); no new route |
| Setting | `settings.avatar: 'photo' | 'animated'` (a new setting; allow it in `cleanSettings`) |

## 5. Decisions the OWNER must make
1. **Realistic photo animation or a stylised character?** Photo animation can look uncanny and raises consent and likeness issues if the photos are of real people (who owns the faces? unknown). Stylised characters are safer. Recommended: stylised 2D, one companion first (Kai).
2. **Tool/format:** Rive or Lottie (designer-friendly) versus hand-written Canvas (full control). Recommended: try Rive or Lottie for Kai only (licence and file size to be checked).
3. **Who makes the art?** An illustrator or an AI-generated base with a designer. Cost: unknown here; get quotes.
4. **Real-time generated video (a paid avatar API)?** Recommended: no for now. It costs per minute (unknown), adds seconds of delay, and sends your voice to a third party.
5. **Default on or off** for low-end phones (recommended: auto detect, user can switch).

## 6. Milestones
| # | Milestone | Done when | Files | First release? |
|---|---|---|---|---|
| M1 | Blink and gentle motion on the photo; respect reduce-motion | Visible on Kai in `Live.tsx` at 30 fps on a mid phone | `src/components/Orb.tsx`, `src/screens/Live.tsx` | **Yes (1-2 days)** |
| M2 | Mouth-open overlay driven by `outLevel` for Kai | Lips follow loudness without lag on a real phone | new `src/components/Avatar.tsx`, `src/lib/lipsync.ts` | No |
| M3 | Stylised Kai rig with 6 mouth shapes and 4 moods (art needed) | The rig plays in a test page | `public/img/avatars/`, `Avatar.tsx` | No |
| M4 | `mood` from the tutor reply; pose changes | A happy correction smiles, a question tilts | `server/index.js`, `src/lib/api.ts`, `Live.tsx` | No |
| M5 | Frame-time guard and the Profile setting | Slow phones auto-fall back to the photo | `Avatar.tsx`, `Profile.tsx`, `server/userdata.js` | No |
| M6 | Other companions (one per day each, art permitting) | All 13 have a rig or fall back to the photo | assets | No |

## 7. The first small step (one week)
- M1 and M2 for Kai only: blink, breathe, mouth overlay. Record a 20 second video for the owner; test on one low-end phone.

## 8. Test plan
- Performance: frame times on at least two real phones (one low-end); battery drain over a 10-minute talk; memory use.
- Visual: all 13 companions fall back correctly; dark and light themes; 390 px and 360 px widths.
- Accessibility: reduce-motion setting; screen reader still announces who is speaking.
- Cannot be verified here: feel on real devices, art quality, legal likeness of photos.

## 9. Risks and how to undo
- Uncanny or off-sync lips: use stylised art, keep animation subtle.
- Battery and heat: 30 fps cap, pause when hidden.
- Delay: the avatar must follow the audio, never lead it; sync on the audio clock.
- Rollback: `settings.avatar = 'photo'` or a server flag `avatar_off`; the photo path stays.

## 10. Production checklist
- Security: assets are static files, no new data flow; no third-party video SDK needed for A and B.
- Privacy/DPDP: no camera is used; if a future "see yourself" video is added, it needs new consent.
- Cost: art; no per-minute fee for versions A and B.
- Performance: lazy load, 30 fps, small assets, test on a 3 GB RAM phone.
- Accessibility: reduce-motion; captions remain; avoid flashing.
- Failure paths: asset fails to load -> the existing photo and ring.

## 11. How we will know it worked
- Metrics: average talk length with the avatar versus photo (A/B once flags exist), thumbs from testers, share of users who switch it off.
- Admin panel: **not available yet** (needs FEAT-003 events and an experiment flag).

## 12. Dependencies
- Needs first: FEAT-001 for the voice to feel live (strongly recommended). Optional: FEAT-004 none; FEAT-019 for the `mood` field evaluation.

## 13. Open questions
- Can Mithi return viseme or phoneme timing? (Not in `TTS-API.md`; ask the Mithi owner.)
- Are the companion photos AI-generated or of real people? (Decides the legal risk. Not stated in the repo.)
