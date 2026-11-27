# Bolo — visual restyle brief ("Clean Pro")

The owner showed a reference app (a fitness app, orange on black) and wants Bolo to look **that professional and clean**. Bolo keeps its own colour (single accent "Iris" violet) but must follow the same visual grammar. The design tokens and shared kit were ALREADY changed; your job is to bring each screen's layout and markup in line. **Presentation only — keep every behaviour, store call, API call, voice call, route and aria label exactly as it works now.**

## What the reference looks like (copy this grammar)
1. **Near-black flat background**, a single soft accent glow at the very top of the screen (`<Aurora />` does this). No grids, no multi-colour auroras, no neon glows, no glassmorphism blur, no rainbow gradients.
2. **One accent colour only** (tokens `cyan` = accent, `violet` = lighter accent — same family). White for primary text, grey for secondary. Mint / amber / rose appear ONLY as small semantic status marks (success tick, warning dot, end-call button).
3. **Heading block at the top of every screen:** a small grey lead line, then a big extra-bold two-word title where the second word is accent-coloured — e.g. lead "Everything you say, in one place", title "Your **progress**". Use `<Title lead="…">Your <em>progress</em></Title>`. No uppercase letter-spaced "eyebrow" as the main heading (small section labels inside cards are fine, sentence case preferred: "This week", "Last night", "Top fixes").
4. **Cards:** solid dark surface (`Card` / `glass`), 1 px hairline border, 24–28 px radius, 16 px padding, 12 px gaps. Card title top-left in bold white 15–16 px, often with a small round accent icon badge (`<IconBadge>`). Cards are calm; only ONE card per screen may be emphasised (accent border via `glow`).
5. **Big numbers:** the key metric in each card is huge and extra-bold (32–56 px, `font-display font-extrabold tabular-nums`) with a tiny grey unit or "/ goal" beside it, and a one-line grey caption below. Metric pairs sit in 2-column grids of small cards.
6. **Photo hero cards:** important cards carry a real photo that fades into the card colour, with text overlaid bottom-left and one pill button — use `<PhotoCard image={…} side="cover"|"right">`. Images: `companion.image`, `scenario.image`, `episode.image`, `game.image`, and `HERO.*` from `src/lib/data.ts`. Files may be missing at runtime (they are being generated) — `PhotoCard`/`Img`/`Orb image=`/`MiniOrb image=` already fall back gracefully, so always design so the card still looks good without the photo.
7. **Decorative accent streak** in the corner of 1–2 flat cards per screen: `<Swoosh />` inside a `relative overflow-hidden` card.
8. **Buttons:** primary = full-width accent pill (`<Button>`), secondary = outlined pill (`variant="ghost"`). Pairs sit side by side at the bottom (outlined left, filled right). Small in-card actions are outlined accent pills (`<Pill tone="accent">` or a small `Chip`).
9. **Chips / filters:** selected chip is solid white with dark text (already how `Chip active` renders); unselected is outlined. Status pills use `<Pill tone="solid|accent|mint|amber|rose|neutral" icon>`.
10. **Icon grid tiles** (for pick-one grids such as games, goals, companions): square card, round solid-accent icon badge centred on top, bold label below.
11. **Lists/leaderboards:** rows as cards with a leading round badge/avatar, bold name, right-aligned bold value and a thin accent progress bar under the row.
12. **Progress visuals:** thick rounded accent arcs/rings (`Ring`), thick rounded bars (`Bar`), simple filled-bar charts in accent with rounded tops. Checklists use mint ticks ("what went well") and amber/rose marks ("what to work on").
13. **Typography:** `font-display` (Plus Jakarta Sans) for headings and numbers, Inter for body. Sizes: title 30, card title 16, body 14–15, caption 12–13. Sentence case everywhere. Short copy.
14. **Spacing:** 20 px screen gutters, 12 px between cards, generous top padding before the heading. Nothing cramped; no more than ~5 cards visible per viewport.

## Kit (already updated — read `src/components/ui.tsx` and `src/components/Orb.tsx`)
`Title`, `PhotoCard`, `Img`, `Swoosh`, `IconBadge`, `Pill`, `Aurora` (now a quiet top glow), `Card`, `Button`, `Chip`, `Ring`, `Bar`, `Segmented`, `Toggle`, `Stepper`, `Slider`, `Sheet`, `Wave`, `Dots`.
`Orb` is now a clean circular **portrait** with a thin accent ring: pass `image={companion.image}` (keep the initial as children for fallback). `MiniOrb` also takes `image`.

## Rules
- Use tokens only (`text-cyan`, `bg-cyan/15`, `border-cyan/60`, `text-muted`, `bg-surface`, `bg-surface2`, `text-ink`…). **Remove hard-coded hex colours, per-item hue gradients, `backdrop-blur`, `mix-blend`, glow box-shadows and text shadows** from your screens. The `hue` fields in data are legacy — do not use them for colour any more.
- Wherever a companion appears, show the portrait (`Orb image`, `MiniOrb image`).
- Keep zero typing, lucide icons only (no emoji), touch targets ≥ 44 px, both themes working (never hard-code white/black text; use `text-ink`, and `text-white` only on photos or solid accent fills).
- Keep Framer Motion entrances and springs, but calm: staggered fade-up, spring taps, animated rings/bars/numbers. Remove looping decorative animations except the orb/voice visuals and the incoming-call pulse.
- Do not edit shared files (`src/lib/*`, `src/components/*`, `App.tsx`, configs) or screens you do not own. If you need a shared change, say so in your report.
- When done run `npx tsc --noEmit` in the app folder and fix all errors in your files. Do not start servers. Report what you changed and anything left.
