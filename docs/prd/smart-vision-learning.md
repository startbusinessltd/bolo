# PRD: Smart Vision Learning (camera), provider pending

**Status:** Briefed   **Date:** 2026-12-10   **Brief:** `docs/features/adaptive-learning.md`   **Contract:** section 8.7
**Relation to `camera-learning.md`:** this PRD EXTENDS and PARTLY SUPERSEDES it (decision D-07).

| Item in `camera-learning.md` | Now |
|---|---|
| Gemini chosen as vision model | SUPERSEDED. No model is chosen. Provider is PENDING. |
| Photo never stored or logged, adults only, phone-local consent, 1 MB JPEG magic-byte check, boxes `[ymin,xmin,ymax,xmax]` 0 to 1000 | KEPT unchanged. |
| Env `VISION_ON`, `DAILY_VISION=10`, `FREE_DAILY_VISION=3`, `AI_COST_VISION_INR=0.23` | KEPT. New: `VISION_PROVIDER` (empty means PENDING). |
| Migrations 008, 009 (vision usage columns) | KEPT, built in M1. |
| Migration 007 `word_lessons` and routes `/api/vision/lessons`, `/api/vision/wrong` | STILL RESERVED, not built (answer 404) until a provider exists. |
| `POST /api/vision/scan` | KEPT with a PENDING answer (503) and a provider-independent contract. |

## Overview
The learner points the camera at something near them and sees its name and meaning in their language. Because no vision model is chosen yet, this release builds the screen, the image rules, the usage counter and the server contract, and shows an honest "not available yet" card. It never invents a detection.

## Business Requirements
- Be honest: PENDING is shown plainly. No demo objects, no fake boxes.
- Adults only at launch. Photo is private: never stored, never logged.
- Easy to plug a provider in later with one adapter file.
- Entry points (D-02): Explore tab tile "Smart Vision"; a button "Scan something near you" on optional vision days (p20 D3, D9; p30 D5, D21; p45 D5, D11). Not on Home.

## Technical Requirements
**API:** `GET /api/vision/status`, `POST /api/vision/scan` (contract 8.7). Order: auth, adult, `VISION_ON`, size and type and JPEG bytes (400, 413, 415), provider state (503 `VISION_PENDING`, no charge), usage, adapter.
**Adapter interface:** `server/learning/vision/adapters/<name>.js` exporting `{ name, analyze(buffer,{lang,explain}) }` returning `{ok, objects:[{name, meanings, box, confidence}], scene?}`.
**Database:** usage columns only (008, 009). No photo table.
**UI:** `/camera` states: unavailable (switch off), PENDING card (no upload, no capture button), consent card (phone-local), capture (`getUserMedia`, canvas resize to 1280 px, JPEG 0.8, size check before upload), uploading, result (only when READY), error. All text from `src/locales/vision.ts` (en, hi).
**Test hook:** `BOLO_TEST_VISION=stub` (non-production) returns fixed objects for a fixed test image.

## Implementation Phases
- ⏳ M1: usage kind `vision` (migrations 008, 009), switch, features reason.
- ⏳ M8: routes, image validation, stub adapter, camera UI, Explore tile, optional-day button.
- ⏳ Later (needs owner): choose provider, write adapter, migration 007 and lessons routes.

## Technical Implementation Details
Raw JPEG body with hard cap; read into memory, dropped after response; access log has route and status only; error handlers never print the body. Client checks status first, so in PENDING nothing is uploaded. Daily limit `DAILY_VISION` counts successful adapter calls only. Learner signal `vision_scan` is recorded only after a READY scan.

## Success Criteria
Brief AC-11 to AC-13. Grep test finds no photo bytes in data folder, stdout or DB. Screen shows PENDING text in en and hi.

## Troubleshooting
Tile missing: `VISION_ON` is 0 or MySQL not configured (check `GET /api/features`). "Not available yet": expected while `VISION_PROVIDER` is empty. 413: photo over 1 MB after resize (client bug). Camera permission denied: show settings help, never loop.

## Future Enhancements
Provider adapter, word lessons from scans (007), "wrong object" feedback, scan-based missions, offline object packs.

## Dependencies
Usage and billing, age gate, M7 route stub, existing camera consent pattern.

## Risks
Owner may pick a provider with different box format (adapter converts). Privacy claims must stay true (tested). Provider cost (placeholder 0.23 INR).

## Notes for AI Agents
Do not call or add any vision model. Do not add fake results, sample images or demo mode in production code; the stub is test-only and gated. Never write image bytes anywhere.

## Current Status
Briefed. Nothing built.
