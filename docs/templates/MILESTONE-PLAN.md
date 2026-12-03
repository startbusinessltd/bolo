# Milestone plan: <feature name>

Each milestone is about one day. Milestones that run at the same time MUST own different files. A shared file has one writer.

| # | Milestone | Owner (person / agent) | Files it owns (only these) | Depends on | Done when |
|---|---|---|---|---|---|
| 1 | Switch + empty route | | `server/<x>.js`, `.env.example` | contract | Route answers 404 when off, 401 when on and signed out |
| 2 | Server logic | | `server/<x>.js` | 1 | API test file passes, N checks |
| 3 | App logic | | `src/lib/<x>.ts` | contract | Unit checks pass |
| 4 | Screen | | `src/screens/<X>.tsx` | 3 | Real-browser script passes |
| 5 | Wire in + docs | main assistant | `src/App.tsx`, `CHANGELOG.md`, `DEPLOY.md` | 2, 3, 4 | Whole test set green |

## Shared files (one writer at a time)
| File | Writer | Milestone |
|---|---|---|

## Can run in parallel
<list of milestone numbers>

## Risky part first
<which milestone and why>

Example (Bolo cloud saving): server (`server/userdata.js`, `server/account.js`, `server/index.js`) and app (`src/lib/cloud.ts`, `src/lib/api.ts`, `src/lib/sync.ts`, `src/screens/Login.tsx`, `src/screens/Profile.tsx`) own disjoint files and can be built in parallel once the contract exists.
