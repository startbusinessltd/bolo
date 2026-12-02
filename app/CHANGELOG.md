# Changelog

## Unreleased

Improvements made after 1.0.4:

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
