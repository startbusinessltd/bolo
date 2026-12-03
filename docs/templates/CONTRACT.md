# Contract: <feature name>

The single source of truth for the data and API shapes. Server and app are built against THIS file. Change it only by announcing the change to everyone building.

**Summary for the Owner (3 lines):** <what the parts promise each other>
**Version:** 1   **Switch:** <name and default off>

## Routes
| Method + path | Who may call | Limit | Request body | Reply 200 | Errors |
|---|---|---|---|---|---|
| `GET /api/<...>` | signed-in account | <n per hour> | none | `{ ... }` | `401 SIGN_IN`, `429` |
Example (Bolo): `PUT /api/me/data`, signed-in, 120 per hour, body `{ baseRev, data }`, reply `{ rev, updatedAt }`, errors `400 BAD_REQUEST`, `409 CONFLICT`, `413 TOO_BIG`.

## Data shapes
| Field | Type | Limits | Notes |
|---|---|---|---|

## Rules that must always hold
1. <e.g. "A save must name the revision it is based on.">
2. <e.g. "Unknown fields are dropped.">

## Privacy and security
- Who can read it: <only the owner of the account>
- Included in "Delete my account" and the data export: yes / no
- Never stored or logged: <phone numbers, audio, ...>

## File ownership
| Side | Files |
|---|---|
| Server | `server/<file>.js` |
| App | `src/lib/<file>.ts`, `src/screens/<file>.tsx` |
| Tests | `qa/<file>.mjs` |

## Not in this contract
<anything people might assume but is not promised>
