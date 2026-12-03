# Test plan: <feature name>

Write this BEFORE building. Every test says what it proves, how to run it and what "pass" means.

## Test data and ports
- Fresh temp `DATA_DIR`, never `app/data/`.
- Port: <e.g. 8899 for the API; never 8787 or 5199 which are the dev stack>
- Switch on for tests: <env var>

## 1. Unit (one function alone)
| Test | Proves | Command | Pass means |
|---|---|---|---|
Example: merge of two copies keeps both lists and never drops a real value.

## 2. API (the routes, including errors)
| Test | Proves | Command | Pass means |
|---|---|---|---|
Example: `node qa/v6-userdata.mjs` : empty GET gives rev 0; stale PUT gives 409; 600 KB cap gives 413; another account cannot read it.

## 3. Real browser (the screen)
| Test | Proves | Command | Pass means |
|---|---|---|---|

## 4. Real phone (a person with a debug APK)
- [ ] Works on mobile data, not only Wi-Fi
- [ ] Microphone and permissions behave
- [ ] Light and dark theme, small screen

## 5. Failure paths
- [ ] Offline   - [ ] Server down   - [ ] Slow server   - [ ] Expired session (401)   - [ ] Double tap   - [ ] Bad or huge input   - [ ] Switch off

## 6. What could NOT be verified here
<Honest list. Example: real SMS, TURN on mobile networks, the live server, real AI quality.>

## Result (fill in after running)
| Command | Passed | Failed | Date |
|---|---|---|---|
