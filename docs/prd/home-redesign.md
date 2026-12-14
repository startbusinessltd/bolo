# PRD: Home screen redesign (layout only)

Status: in build (2026-12-14). Source: owner's brief in chat. The design reference it mentions was not attached.

## Problem
Home shows many blocks with similar weight. The camera has no entry on Home. Streak and XP are small.

## Scope (presentation only)
Order: header (avatar, greeting, name, streak and XP pills) → learning path card(s) → Kai card → Smart Camera card → Learning Loop (learner type always selectable) → Also today → week card → progress → situations → explore → growth cards.

- Same colors, theme tokens and fonts. No new packages or images.
- Smart Camera card opens the existing `/camera`. It shows only when the server has the camera on (`VISION_ON`), same rule as Explore.
- All numbers come from the sources Home already uses. No backend, database, API, streak rule or navigation change.

## Out of scope (needs separate approval)
Any change to how streak, XP, daily minutes or progress are calculated or synced; new "recommendations" or "recently explored" data.

## Done when
Type check and the app-language check pass; Home works at 360, 412 and 768 px in Hindi and English with no sideways scroll; camera card shows only with the camera on; existing Home tests pass.
