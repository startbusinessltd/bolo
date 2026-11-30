# Bolo

Bolo is a language-learning app: you speak with an AI tutor, take voice lessons, play word games and climb a leaderboard.
It is one React web app that also ships as an Android app (Capacitor), talking to a small Node server.

## Folder map

| Path | What it is |
|---|---|
| `src/` | The app (React + TypeScript + Tailwind). `screens/` = pages, `components/` = shared pieces, `lib/` = API client, state, config (`lib/config.ts` has `APP_VERSION` and the `LEGAL` links). |
| `server/` | The Node API (`index.js`), plus auth, progress, community, TTS and the optional `mithi/` voice engine. Notes: `server/README-V4.md`. |
| `data/` | Runtime data of the dev server (users, progress, TTS cache). Local only; never ship or commit real user data. |
| `android/` | The Android project (Capacitor). `app/build.gradle` holds signing and version rules. |
| `android-assets/`, `public/` | Icons, splash sources and static files. |
| `qa/` | Test and check scripts (see "QA scripts"). |
| `build-debug-apk.ps1`, `build-apk.ps1`, `build-aab.ps1` | Android build scripts. |
| `DESIGN-BRIEF.md` | The design brief (Sky theme, look and feel). Read it before changing the UI. |
| `CONTRACT.md`, `CONTRACT-V4.md`, `STYLE.md` | API contracts and code style notes. |
| `CHANGELOG.md` | What changed in each version. |
| `../BOLO-V4-REPORT.md` | HISTORICAL report about version 4. Kept for reference only; it is not kept up to date. |

## Requirements

- Node 20 or newer
- JDK 21 (Android builds)
- Android SDK with platform 36 (set `ANDROID_HOME`, or pass `-Sdk` to the scripts)

## Run the web app and server (development)

```
npm install
npm run dev
```

`npm run dev` starts the API on port **8787** and the web app on **5199** (open http://127.0.0.1:5199). The web app proxies `/api`
to the server. You can also run them separately: `npm run api` and `npm run web`.

- No AI keys are needed for a demo: the app and server start without them (AI features that need a key simply stay off).
- Sign in on the login screen. In development the one-time code (OTP) is **shown on the login screen** instead of being sent.
- Real keys and server settings: copy `.env.example` and see [`server/DEPLOY.md`](server/DEPLOY.md) (being written/updated).
- Type check only: `npm run typecheck`.

## Build a debug APK (for testing on a phone)

```
powershell -ExecutionPolicy Bypass -File build-debug-apk.ps1
```

Needs no release key. It builds the web app, syncs Capacitor and runs gradle `assembleDebug`. The file is saved next to the app folder as
`Bolo-<yyyyMMdd>-v<version>.apk` (use `-Out` for another place, `-ApiBase` to point at another server, default `https://bolo.bsoft.ltd`).
Defaults are `-Jdk "C:\Program Files\Java\jdk-21"` and `-Sdk "C:\Users\ankit\Android\Sdk"`; change them on another PC.

## Build the Play Store bundle (AAB)

Google Play needs an `.aab`, signed with your **release key**.

1. Create the release key once (keep it safe and backed up):
   `keytool -genkeypair -v -keystore bolo-release.jks -alias bolo -keyalg RSA -keysize 2048 -validity 10000`
2. Write a file `keystore.local.properties` (never commit it) with four lines:
   ```
   storeFile=C:/path/to/bolo-release.jks
   storePassword=...
   keyAlias=bolo
   keyPassword=...
   ```
   Put it at `D:/deploy/bolo/keystore.local.properties`, or `android/keystore.local.properties`, or `%USERPROFILE%\.bolo\keystore.local.properties`,
   or anywhere and set the environment variable `BOLO_KEYSTORE_PROPS` to its path (or pass `-KeyProps <path>` to the script).
3. Build:
   ```
   powershell -ExecutionPolicy Bypass -File build-aab.ps1
   ```
   Result: `Bolo-<yyyyMMdd>-v<version>.aab` in the folder above the app. Add `-DryRun` to only check tools and the key.
4. Upload it in Play Console. Turn on **Play App Signing** (Google keeps the final signing key; your key above is the "upload key", which can be reset
   if lost). Without Play App Signing, losing the key means you can never update the app.

If the key is missing or incomplete, the build **stops with a plain message**; it never makes an unsigned app.
`build-apk.ps1` makes a signed release APK (for sideloading) the same way.

**Version number:** change `version` in `package.json` only for the app itself; `android/app/build.gradle` reads it
(`versionCode = major*10000 + minor*100 + patch`). Keep `APP_VERSION` in `src/lib/config.ts` equal to it by hand.

## Environment variables

See `.env.example` for the server settings and [`server/DEPLOY.md`](server/DEPLOY.md) for putting the server online.
The app itself only needs `VITE_API_BASE` at build time (the Android scripts set it; the browser build uses the same origin).

## QA scripts (`qa/`)

Node scripts (`.mjs`; a few `.py`) that drive the app and API with `puppeteer-core` (a Chrome/Edge must be installed) and plain HTTP checks.
Most need the dev stack running (`npm run dev`, ports 5199 and 8787); some read env options such as `QA_SET`, `QA_DATA_DIR`, `QA_HEALTH_KEY`.
Reports from earlier rounds are the `V*-QA-*.md` files in the same folder. Run one with `node qa/<name>.mjs`; read the top of the file first, since some
change data in the dev server.

## Before the Play Store checklist

- [ ] Privacy policy, terms, support and delete-account pages are live at the `LEGAL` addresses in `src/lib/config.ts` (currently under `https://bolo.bsoft.ltd/`).
- [ ] Account deletion works inside the app and on the web page (Play requires both).
- [ ] Release key created, backed up, and Play App Signing turned on.
- [ ] A TURN server is set up so voice calls between users work on mobile networks.
- [ ] Decide: real payments, or free launch (no paid features in the first release).
- [ ] Push notifications are NOT built yet: the reminder toggles in the app are not connected to real notifications and `POST_NOTIFICATIONS` is not requested. Do not promise reminders in the store listing.
- [ ] Version in `package.json` and `src/lib/config.ts` match; AAB built with `build-aab.ps1`; tested on a real phone first.
