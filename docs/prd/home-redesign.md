# Home Page Redesign - Technical PRD

## Overview
This document outlines the requirements for redesigning the Home page of Bolo. The new Home puts speaking first, shows one clear next step, and removes repeated entry points, to support daily practice.

## Business Requirements
### Learning
- The user can start a talk with the tutor from the first screen without scrolling.
- The user sees today's goal progress and the next step at a glance.
- Every action on the old Home stays reachable.
### Data
- Only real data is shown. No demo numbers.

## Technical Requirements
### Database Schema
No change.
### API Endpoints
No change. Uses `GET /api/plan` and `GET /api/growth` as before.
### User Interface Requirements
#### Home (`/home`)
Order: header, streak-freeze notice, course card (beginners), tutor stage, today's path, also today, beginner week card, progress, practise scenes, explore, growth tiles.
- Tutor stage: talk button, switch tutor (tap chip or long press), daily goal as one text row (voice-wave bars removed on owner request, 2026-12-07).
- Day 1: tutor stage, first task, first story only.
- Errors: weekly plan shows offline / unreachable / unavailable text as before.
- Bottom navigation and mic button are unchanged.

## Implementation Phases
### Phase 1: Redesign - ✅ COMPLETED
**Objective**: New layout with the same behaviour.
**Tasks**
1. Rebuild `Home.tsx` and `LoopCard.tsx`.
2. Check 360 px and 412 px, light and dark, day 1 and returning user.
3. Run type check, tests and APK build.

**Deliverables**: new Home, test results, APK.

## Technical Implementation Details
### Key Files
- `app/src/screens/Home.tsx` - page layout and tutor stage.
- `app/src/screens/parts/LoopCard.tsx` - today's path.
### Implementation Patterns
Reuses `components/ui.tsx` and theme tokens in `index.css`.
### Important Notes
- QA tests depend on `data-testid="loop-card"`, `data-step`, `data-course-card`, `data-week-card`, `data-testid="freeze-notice"`.
- Old files are saved in `Home-backup-20261207/` (outside the repo).

## Success Criteria
- [x] Talk button visible without scrolling at 360x740.
- [x] No horizontal overflow, nothing hidden at the end of scroll.
- [x] All old destinations reachable.
- [x] Type check, v7-path (74/0) and v7-week (78/0) pass.
- [ ] Checked on a real phone.

## Troubleshooting Guide
None yet.

## Future Enhancements
- Home text in the app language (most of it is English only today).

## Dependencies
### External Dependencies
None new.
### Internal Dependencies
Store (`lib/store.ts`), course progress, growth cards.

## Risks and Mitigation
### Technical Risks
- **Risk**: old QA scripts expect old layout. **Mitigation**: keep test hooks; run them.
### User Experience Risks
- **Risk**: returning users look for the old Connect card. **Mitigation**: still in the path, Explore row and bottom bar.

## Notes for AI Agents
Keep phase markers, success criteria and Current Status up to date. Cite code as file:line.

## Current Status
**Last Updated**: 2026-12-07
**Current Phase**: Phase 1 done
**Status**: ✅ COMPLETED in code
**Next Steps**: owner tests `Bolo-20261207-v10.1.apk` on a phone.
