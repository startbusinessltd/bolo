# PRD: Premium two-way word matching + learning-screen spacing

Status: In build (owner request 2026-12-11). Builds on [engaging-learning-feedback.md](engaging-learning-feedback.md); same reward rules, same server pipeline.

## Problem
Matching is basic and forces left-then-right. Learning screens waste height (padding, fixed heights).

## In scope
1. Two-way matching: first tap from either column; second tap from the opposite column; same-column tap switches the selection with a short hint; drag a card onto its partner (pointer/touch); correct pairs lock; wrong pairs go red, shake, reset; no double/conflicting taps.
2. Premium look: depth, selected state, header with compact progress, combo chip, bottom action bar (Hint, Shuffle). Original Bolo parrot mascot drawn in SVG (moods: idle, happy, excited, supportive, proud) - no copied art, no paid asset.
3. Listen & Learn (speaker on cards using the existing TTS speak(), no new API), Smart Hint (first letter, then clue from item gloss, then example; a hinted pair pays 0 XP, server-enforced), Learn More after a correct pair (meaning, example + Hindi from the block's item data; short, optional), Smart Shuffle (left and right independently, never changes mid-selection; Shuffle button only when nothing is selected).
4. Adaptive: server stores which item keys were missed per exercise (existing metrics JSON, no new table); a "weak words" list from the existing revision rows; modes built on existing content: Standard, Meaning-to-word (either-side start makes this natural), Listen-and-match (audio cards), Review mistakes (weak words, local round, pays nothing), Timed challenge (local, pays nothing). Daily Word Challenge hooks to the existing 'daily' entry later (not in this build).
5. Rewards unchanged: 4 XP per first-try pair, +2 per run of 3 (combo), +6 perfect, server verified, cap 600. Best combo shown from server. Hint = pair pays 0. Practice modes (review/timed/listen-local) pay nothing.
6. Completion: matches done, accuracy, XP (server value), best combo, mistakes list with review, badges only if earned.
7. Spacing: one set of spacing tokens, compact page padding/gaps/headers/footers, no fixed-height floors that clip, safe areas, height-aware tweaks for small phones, tablet column, desktop frame by dvh. Text size and 44 px targets unchanged.

## Out of scope
New currencies, new tables, replacing TTS/STT, ML, new npm packages.

## Server contract (additive)
Answer request for match_pairs: `hints?: int[]` (original pair indexes, max 20, validated). Response adds `best: int` (longest first-try run), `misses: string[]` (item keys `<UNIT>.<itemId>` of pairs not first-try), `hinted: int`. Hinted pairs count as not first-try for XP.

## Honest limits
Real Android touch/drag feel, real audio and enjoyment are not verifiable here.
