# Changelog

## Unreleased

Improvements made after 1.0.4:

- Fix: Android window, status bar and navigation bar now follow the light/dark theme (new BoloTheme plugin); the app shows its real version (read from package.json).
- Fix: scenario missions tick only when the tutor judges the learner really did them (no more turn counting); with no AI nothing advances.
- Honesty: no Pro badges or locks in the Play build, honest "Pro preview" wording otherwise, Membership lists only features that exist; clearer "answered too fast" quiz message; quick consecutive privacy toggles all save; 44 px scenario options; cut-off text fixed; paused and banned accounts are no longer reported as ready to call.
- Docs: feature playbook (docs/FEATURE-WORKFLOW.md, templates, code map, glossary, worked example), 20 feature briefs (docs/features) and the feature-workflow skill.
- Admin: the Overview chart is now an App growth card (Growth, New accounts, Sign-ins, Daily active, Stickiness, Retention) with 14/30/90 days, Bars/Line/Area/Table, Day/Week/Month, compare with the previous period, running total, new-vs-returning sign-ins, full screen and CSV download, backed by the new key-protected GET /api/admin/growth (counts only).
- Moderation: a Reports page next to the Logins admin page (/api/admin/moderation, same ADMIN_KEY) to review reported people and Dismiss, Pause 24 h, Pause 7 days, Ban or Lift. Pauses grow with each strike (24 h, then 7 days, then 7 days with review); only an admin can ban for good. One under-age report puts calls on hold at once for review. Optional alerts to a chat webhook (MOD_WEBHOOK_URL). A ban survives deleting the account. Every admin action is written to an audit log.
- Learners see a clear, kind message when calls are paused or turned off, with a help link.
- Learner data is saved to the account on the server (lessons, word cards, memory, level check, goals, settings) and restored on a new phone, after a reinstall or after signing out. It is merged, never overwritten, and uploaded only after the server copy was read. Audio is never saved. Included in "Delete my account" and the data export.
- Fix: double blue outline on the login phone-number field.
- Fix: the "Use my phone number" button (Google phone-number sheet) now opens.
- Login uses the phone's own keyboard (the page moves up instead of being covered).
- Self-hosted fonts and a faster start (no waiting on outside font servers).
- Account deletion inside the app.
- Daily limits on AI use per user.
- Safety rules for the AI tutor.
- Crash reports.
- Safer Android release build: a release or Play bundle can no longer be made unsigned (it stops with a clear message); one version number (`package.json`) feeds the Android version; new `build-aab.ps1` for the Play Store; scripts no longer depend on one person's PC paths; light status bar and splash that match the Sky theme; key files are git-ignored.

## 1.0.4

The "Sky" redesign:

- New blue Sky theme.
- New Explore tab.
- New Home screen.
- Games redesigned.
- Flags and photos.
