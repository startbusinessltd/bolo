# Bolo — build contract for screen authors

Bolo is a voice-first AI language tutor (React 18 + Vite + TypeScript + Tailwind 3 + Framer Motion 11 + zustand + react-router 6 + lucide-react).
The foundation is DONE and type-checks. You implement screens only, by REPLACING stub files in `src/screens/`.

## Read these first (they are the API you build on)
- `src/components/ui.tsx` — Screen, Button, IconButton, Chip, Card, Ring, CountUp, Bar, Toggle, Stepper, Segmented, Slider, Sheet, Wave, Dots, Eyebrow, Skeleton, EmptyState, BottomNav, Aurora, motion presets (`spring`, `fadeUp`, `stagger`, `item`)
- `src/components/Orb.tsx` — `Orb` (the living AI orb; states idle/listening/thinking/speaking/paused) and `MiniOrb` (avatar)
- `src/lib/data.ts` — LANGUAGES, EXPLAIN_LANGS, GOALS, COMPANIONS, SCENARIOS, GAMES, STORY, SKILL_CLUSTERS, PLANS, helpers
- `src/lib/store.ts` — `useStore` (persisted profile, sessions, vocab, memory, xp, streak…), helpers `dueVocab`, `weekMinutes`, `minutesTodayOf`, `levelFromXp`, `tutorProfile`, `haptic`
- `src/lib/api.ts` — `api.chat / stt / assess / analyze / explain / generate / health`
- `src/lib/voice.ts` — `speak(text,{lang,voice,rate})`, `stopSpeaking`, `ensureMic`, `listenOnce`, `stopListening`, `micLevel`, `outLevel`, and the full loop hook `useConversation`
- `src/App.tsx` — routes (do not edit) · `tailwind.config.js` + `src/index.css` — tokens

## Hard rules
1. **ZERO TYPING.** Never render `<input type="text">`, `<textarea>` or anything that opens a keyboard. Use taps, chips, Segmented, Stepper, Slider, Toggle, swipes and voice (`listenOnce` + `api.stt`).
2. **Do not edit shared files** (`src/lib/*`, `src/components/*`, `App.tsx`, configs, other agents' screens). If you truly need a shared change, put a helper inside your own screen file and mention it in your final report.
3. Each screen file `export default function Name()`. Extra components private to your screens go in `src/screens/parts/<YourArea>*.tsx`.
4. Wrap every screen in `<Screen>` (it provides the page transition, safe areas, header/back, footer slot, and `nav` for the bottom tab bar). The stage is a phone-sized container (`#stage`, ~412×880 on desktop, full screen on mobile); design for 360–430 px width. No horizontal scroll.
5. **Design language — "Obsidian Neural", futuristic and premium:** dark-first, deep navy glass cards (`glass`, `Card`), glowing orbs, cyan = action, violet = AI, mint = success, amber = warm/streak, rose = error/end. Use tokens only (`bg-bg`, `bg-surface`, `text-ink`, `text-muted`, `text-dim`, `text-cyan`, `border-cyan/50`, …) so light theme works. Headings `font-display`. One hero and ONE primary `Button` per screen, short copy (1–2 lines). Generous spacing.
6. **Motion (Framer Motion) is a feature:** staggered entrances (`stagger`/`item`), spring taps, `layoutId` shared elements, `AnimatePresence` for cards/sheets, animated numbers/rings. Animate only transform/opacity. Keep it smooth; respect reduced motion (MotionConfig already set).
7. **Icons: lucide-react only. No emoji as icons.** Icon-only buttons need `label` (IconButton does this). Touch targets ≥ 44 px. Text ≥ 12 px, body 14–16 px.
8. Real behaviour, not mock-ups: read/write `useStore`, call `api`, use the voice engine. Every async call needs a loading state and a graceful fallback (APIs can fail; `api.generate` may return null).
9. Audio can only start after a user tap. Call `speak()` / `conversation.start()` from tap handlers.
10. TypeScript strict. When finished run `npx tsc --noEmit` from the app folder and fix every error **in your own files** (other agents are writing other screens at the same time — ignore errors in files you do not own). Do not run `npm run dev` or `vite build`; do not start servers.
11. Final report: list files written, anything stubbed/simplified, and any shared-file change you need.

## Voice cheatsheet
```tsx
const companion = companionById(useStore(s => s.companionId));
const c = useConversation({ companion, mode: 'chat', context: 'Topic: weekend plans.', opener: 'optional first line' });
// c.phase: 'idle'|'speaking'|'listening'|'thinking'|'paused'   c.turns: Turn[]   c.suggestions: string[]
// c.correction (latest) + c.clearCorrection()   c.misses (consecutive "didn't catch that")   c.seconds   c.micOk
// c.start() (from a tap)  c.stop() -> Turn[]   c.say(text) (suggestion chip)   c.interrupt()   c.pause()/c.resume()   c.replay() (slow repeat)
<Orb state={c.phase} hue={companion.hue} onClick={c.interrupt} label="Tap to interrupt" />
```
One-off: `await ensureMic(); const r = await listenOnce(); if (r.blob) text = await api.stt(r.blob, lang)`.
Speak a line: `speak('Hello', { lang: 'en', voice: companion.voice })` (Mithi v2 Flash for English + Indian languages, device voice otherwise).
Levels for visuals: `<Wave level={micLevel} />`, `<Orb level={outLevel} />`.

## Routes (already registered)
`/` Splash · `/welcome` · `/language` · `/goal` · `/permission` · `/assessment` · `/dna` · `/account` · `/companion` · `/rhythm`
`/home` · `/live?companion=&mode=chat|scenario&scenario=&topic=&difficulty=&mood=` · `/recap/:id` · `/vocab`
`/explore` · `/companion/:id` · `/scenario/:id` · `/game/:id` · `/story`
`/progress` · `/timeline` · `/galaxy` · `/profile` · `/membership` · `/call`
`Celebration` is a global overlay rendered by App (reads `store.pendingCelebration`).

## Session lifecycle (who writes what)
- Live / Story / Game / Scenario end → build a `Session` (`id = String(Date.now())`, `xp ≈ 5/min + 10`), `addSession(session)`, then `navigate('/recap/' + id, { replace: true })`.
- Recap loads the session by id, calls `api.analyze(transcript, seconds)` once if `scores` is missing, saves with `updateSession`, and `addVocab(words)`.
- Onboarding sets `onboarded: true` on the last step, then `navigate('/home', { replace: true })`.
