# Zakhira-e-Kisaan: Backend

REST API for a cold-storage management system. It enforces chamber capacity and crop rules, tracks temperature exposure, controls Gate Passes by unpaid bills, and keeps a permanent history of every event.

**Stack:** Node.js (LTS 20 or 22), Express, SQLite (`better-sqlite3`), JWT login.
**Software Construction PBL | BESE-30ABC | Fall 2026**

## Contents
1. [Run it](#1-run-it)
2. [Project structure](#2-project-structure)
3. [Sample data and logins](#3-sample-data-and-logins)
4. [Login and roles](#4-login-and-roles)
5. [Conventions](#5-conventions)
6. [How each feature works](#6-how-each-feature-works)
7. [API: request and response formats](#7-api-request-and-response-formats)
8. [Event history format](#8-event-history-format)
9. [Testing](#9-testing)
10. [Troubleshooting](#10-troubleshooting)

---

## 1. Run it

```bash
git clone https://github.com/YOUR-USERNAME/zakhira-e-kisaan.git
cd zakhira-e-kisaan/backend
npm install
cp .env.example .env        # Windows: copy .env.example .env
npm run seed                # creates the database with sample data
npm start                   # or: npm run dev (auto-restart)
```

Check it works: open `http://localhost:5000/api/health`. Expected: `{ "ok": true }`.

**`.env` settings**

| Variable | Required | Meaning |
|---|---|---|
| `PORT` | No (5000) | Port to listen on |
| `JWT_SECRET` | **Yes** | Any long random text, used to sign login tokens |
| `DB_FILE` | No | Database file path (default `backend/zakhira.db`) |

**Scripts:** `npm start` (run), `npm run dev` (run with auto-restart), `npm run seed` (**deletes** the old database and rebuilds it with sample data).

**With the frontend:** run the backend in one terminal and the React app (`frontend/`, usually port 5173 or 3000) in another. The frontend calls `http://localhost:5000/api/...`. CORS is open to all ports.

---

## 2. Project structure

```
backend/src/
  server.js, app.js      start the server, attach routes
  db.js, schema.sql      open the database, create tables
  seed.js                sample data
  middleware/auth.js     login check and role check
  services/
    events.js            recordEvent, verifyChain (permanent history)
    exposure.js          reading validation and exposure calculation (F2)
    gatepass.js          balance and Gate Pass decision (F3)
  routes/
    auth.js  lots.js  readings.js  billing.js  gatepass.js  reports.js
```

---

## 3. Sample data and logins

`npm run seed` creates:

| Username | Password | Role |
|---|---|---|
| `clerk1` | `clerk123` | clerk |
| `owner1` | `owner123` | owner |
| `trader1` | `trader123` | trader (Ali Traders) |

| Crops (sample values) | Safe range | Tolerance |
|---|---|---|
| 1 Potato | 4 to 8 °C | 48 hours |
| 2 Apple | 0 to 4 °C | 36 hours |
| 3 Kinnow | 4 to 8 °C | 24 hours |

| Chamber | Capacity | Accepts |
|---|---|---|
| 1 Chamber A | 500 crates | Potato, Kinnow |
| 2 Chamber B | 300 crates | Apple |
| 3 Chamber C | 400 crates | Potato, Apple, Kinnow |

Traders: 1 Ali Traders, 2 Bashir and Sons.
**Sample lot 1:** Ali Traders, 100 crates of Potato in Chamber A, value PKR 100,000, taken in 10 days before the seed ran. **Bill:** PKR 60,000, nothing paid. This lets you demo a blocked Gate Pass straight away.

---

## 4. Login and roles

1. `POST /api/auth/login` returns a `token`.
2. Send it on every other request as a header: `Authorization: Bearer <token>`. Tokens last 8 hours.

| Action | clerk | owner | trader |
|---|:-:|:-:|:-:|
| View crops and chambers | Yes | Yes | Yes |
| Traders, intake, readings, bills, payments, Gate Pass | Yes | Yes | No |
| Override a blocked Gate Pass | No | **Yes** | No |
| Verify history integrity | No | **Yes** | No |
| View lots, balance, history, reports | All | All | **Own only** |

---

## 5. Conventions

| Topic | Format |
|---|---|
| Bodies | JSON (`Content-Type: application/json`). Only the CSV upload uses form-data |
| Date and time | ISO 8601 text, for example `2026-11-21T08:00:00Z` |
| Temperature | Number in °C, for example `6.5` |
| Money | Plain number in PKR, for example `60000` (no symbol or commas) |
| Crates | Whole number above 0 |
| Errors | Always `{ "error": "message" }` |

**Status codes:** `200` OK, `201` created, `400` invalid input, `401` not logged in or token expired, `403` not allowed (or Gate Pass blocked), `404` not found, `500` server error.

---

## 6. How each feature works

### F1: Crate intake and chamber allocation
A lot is created only if the chamber **accepts the crop** and has **enough free space** (free space = capacity minus crates remaining in the chamber). Crates and declared value must be above 0.

### F2: Temperature logging and exposure alerts
Each reading is checked, in this order:

| Check | Error |
|---|---|
| Chamber exists | `Unknown chamber` |
| Temperature is a number | `Temperature is not a number` |
| Between -30 and 60 °C | `Temperature outside possible range (-30 to 60)` |
| Valid date | `Invalid date or time` |
| Not more than 1 hour in the future | `Date is in the future` |
| Not already saved for that chamber and time | `Duplicate reading for this chamber and time` |
| Not older than the chamber's latest reading | `Older than the latest saved reading of this chamber` |

**Exposure** (for every lot in that chamber with crates remaining):
1. Gap = hours since the previous reading of the chamber, or since the lot's intake if later. Capped at **24 hours**.
2. If the temperature is **outside** the crop range (the limits themselves count as inside), add the gap to the lot's `exposure_hours`.
3. Level = exposure divided by the crop's tolerance: **below 50% NORMAL, 50% or more WARNING, 100% or more CRITICAL**.
4. An `ALERT` event is saved only when the level gets worse.

Example (Potato, 48 h tolerance): Day 1 at 6 °C gives 0 h NORMAL. Day 2 at 12 °C gives 24 h (50%) WARNING. Day 3 at 12 °C gives 48 h (100%) CRITICAL.

### F3: Payments and Gate Pass
- **U** (unpaid bill) = all bills of the trader minus all payments.
- **V** (stock left after this withdrawal) = for each lot of the trader, `crates left / crates brought in x declared value`, added up.
- **If U is greater than V, the Gate Pass is BLOCKED.** Minimum payment = `U - V` rounded up. Equal is allowed.
- You cannot withdraw more than the crates remaining.
- Only the **owner** can override a block, with a reason of at least 5 characters.

Example: lot of 100 crates worth 100,000, bill 60,000, withdraw 50 crates. V = 50,000, U = 60,000, so blocked, minimum payment **10,000**. After paying 10,000, U = 50,000 and the pass is allowed.

### F4: Billing
The frontend calculates the bill (flat or slab rate, late penalty). The backend only **stores** it (`POST /bills`) and uses it as part of U.

### F5: Permanent history and reports
Every intake, reading, alert, bill, payment and Gate Pass decision is saved as an event. Events **cannot be edited or deleted** (database triggers), and each one stores a hash of the previous one, so tampering is detectable with `GET /events/verify`. Report endpoints return the data as JSON; PDF and CSV export is done in the frontend.

---

## 7. API: request and response formats

Base URL: `http://localhost:5000/api`. "Auth" shows who may call it ("Any" = any logged-in user).

### Login

**`POST /auth/login`** (no auth)
```json
{ "username": "clerk1", "password": "clerk123" }
```
Response `200`:
```json
{ "token": "eyJhbGci...", "user": { "id": 1, "username": "clerk1", "role": "clerk", "trader_id": null } }
```
Error: `401 Wrong username or password`.

`GET /auth/me` (Any) returns the logged-in user.

### Crops, traders, chambers (F1 support)

| Request | Auth | Response |
|---|---|---|
| `GET /crops` | Any | `[ { "id": 1, "name": "Potato", "min_temp": 4, "max_temp": 8, "tolerance_hours": 48 } ]` |
| `GET /traders` | clerk, owner | `[ { "id": 1, "name": "Ali Traders", "phone": "0300-1111111" } ]` |
| `GET /chambers` | Any | `[ { "id": 1, "name": "Chamber A", "capacity_crates": 500, "free_crates": 400, "crop_ids": [1, 3] } ]` |
| `GET /chambers/compatible?crop_id=1&crates=80` | Any | Same as above without `crop_ids`, only chambers that accept the crop and have the space. `[]` if none fit |

**`POST /traders`** (clerk, owner)
```json
{ "name": "New Trader", "phone": "0300-3333333" }
```
`phone` is optional. Response `201`: `{ "id": 3, "name": "New Trader", "phone": "0300-3333333" }`.

### Lots (F1)

**`POST /lots`** (clerk, owner)
```json
{
  "trader_id": 1,
  "crop_id": 1,
  "chamber_id": 3,
  "crates": 20,
  "declared_value": 20000,
  "season_end_date": "2027-03-31"
}
```
`season_end_date` is optional. Response `201`: `{ "id": 2 }`.

| Error (400) | Cause |
|---|---|
| `Trader, crop and chamber are required` | missing id |
| `Crates must be a whole number above 0` | crates is 0, negative or decimal |
| `Declared value must be above 0` | value is 0 or negative |
| `This chamber does not accept this crop` | incompatible crop |
| `Not enough space. Free crates: N` | over capacity |

`GET /lots` (Any) returns lots with extra `crop_name` and `trader_name` (a trader sees only their own). `GET /lots/:id` (Any) returns one lot.
Lot fields: `id, trader_id, crop_id, chamber_id, crates_in, crates_remaining, declared_value, intake_at, season_end_date, exposure_hours, alert_level`.

### Temperature readings (F2)

**`POST /readings`** manual entry (clerk, owner)
```json
{ "chamber_id": 1, "recorded_at": "2026-11-21T08:00:00Z", "temperature": 12.5 }
```
Response `201`:
```json
{ "ok": true, "affected": [ { "lot_id": 1, "exposure_hours": 24, "level": "WARNING" } ] }
```
`affected` is empty if no lot is in the chamber (the reading is still saved). Errors: `400` with one of the messages in the F2 table above.

**`POST /readings/csv`** upload (clerk, owner). Send `multipart/form-data` with one file in a field named **`file`**.

CSV format: header row exactly as shown, rows **oldest first**.
```csv
chamber_id,recorded_at,temperature
1,2026-11-20T08:00:00Z,6.0
1,2026-11-21T08:00:00Z,12.5
1,2026-11-21T08:00:00Z,12.5
1,2026-11-22T08:00:00Z,abc
```
Response `200` (each row is checked separately; the header is row 1):
```json
{
  "total": 4,
  "accepted_count": 2,
  "rejected_count": 2,
  "accepted": [ { "row": 2, "affected": [ { "lot_id": 1, "exposure_hours": 0, "level": "NORMAL" } ] } ],
  "rejected": [
    { "row": 4, "reason": "Duplicate reading for this chamber and time" },
    { "row": 5, "reason": "Temperature is not a number" }
  ]
}
```
Errors: `400 Please upload a CSV file in the field named file`, `400 The file is not a valid CSV`.

**`GET /readings?chamber_id=1`** (clerk, owner): latest 100 readings, newest first:
`[ { "id": 5, "chamber_id": 1, "recorded_at": "2026-11-21T08:00:00.000Z", "temperature": 12.5, "source": "MANUAL" } ]`

**`GET /lots/:id/exposure`** (Any):
```json
{ "exposure_hours": 24, "tolerance_hours": 48, "percent": 50, "level": "WARNING" }
```

### Bills and payments (F4 storage, F3 inputs)

**`POST /bills`** (clerk, owner): the frontend sends the finished bill.
```json
{
  "trader_id": 1,
  "lot_id": 1,
  "amount": 60000,
  "breakdown": { "rate_type": "flat", "storage": 50000, "late_penalty": 10000 }
}
```
`lot_id` and `breakdown` are optional (`breakdown` is any JSON). Response `201`: `{ "id": 2 }`.

**`POST /payments`** (clerk, owner)
```json
{ "trader_id": 1, "lot_id": 1, "amount": 10000, "method": "cash" }
```
`lot_id` and `method` are optional. Response `201`:
```json
{ "id": 1, "balance": { "billed": 60000, "paid": 10000, "unpaid": 50000, "stock_value": 100000 } }
```
Both return `400 trader_id and an amount above 0 are required` on bad input.

**`GET /traders/:id/balance`** (Any; a trader sees only their own):
```json
{ "billed": 60000, "paid": 10000, "unpaid": 50000, "stock_value": 100000 }
```

### Gate Pass (F3)

**`POST /gatepass/check`** (clerk, owner): shows the decision, changes nothing.
```json
{ "lot_id": 1, "crates": 50 }
```
Response `200`:
```json
{ "allowed": false, "unpaid_bill": 60000, "remaining_value": 50000, "min_payment": 10000 }
```

**`POST /gatepass/issue`** (clerk, owner): releases the crates if allowed.
```json
{ "lot_id": 1, "crates": 50, "override_reason": "Owner approved, long-time client" }
```
`override_reason` is only for an owner overriding a block.

| Situation | Status | Body |
|---|---|---|
| Allowed | 201 | `{ "allowed": true, "overridden": false, "gate_pass_id": 3 }` |
| Blocked | **403** | `{ "allowed": false, "unpaid_bill": 60000, "remaining_value": 50000, "min_payment": 10000 }` |
| Owner override | 201 | `{ "allowed": true, "overridden": true, "gate_pass_id": 4 }` |
| Clerk tries override | 403 | `{ "error": "Only the owner can override a block" }` |
| Reason under 5 characters | 400 | `{ "error": "Please give a proper reason for the override" }` |
| Bad input | 400 | `Lot not found`, `Crates must be a whole number above 0`, or `Only N crates remain in this lot` |

> A blocked pass is HTTP **403** with `allowed: false`. The frontend must read the body and show `min_payment`, not treat it as a crash.

### History and reports (F5)

**`GET /lots/:id/history`** (Any; trader own only):
```json
{
  "lot": { "id": 1, "crop_name": "Potato", "trader_name": "Ali Traders" },
  "events": [
    { "id": 1, "event_type": "LOT_INTAKE", "payload": { "crates": 100 }, "created_at": "2026-11-17T09:00:00.000Z", "hash": "a3f9..." }
  ]
}
```
(`lot` also contains all lot fields. Events are in order.)

**`GET /reports/spoilage/:lotId`** (Any; trader own only): evidence for spoilage disputes.
```json
{
  "lot": { "id": 1, "crop_name": "Potato", "min_temp": 4, "max_temp": 8, "tolerance_hours": 48 },
  "safe_range": { "min": 4, "max": 8 },
  "exposure_hours": 48,
  "tolerance_hours": 48,
  "alert_level": "CRITICAL",
  "out_of_range_readings": [ { "event_type": "READING", "payload": { "temperature": 12, "hours_added": 24 }, "created_at": "..." } ],
  "alerts": [ { "event_type": "ALERT", "payload": { "level": "WARNING" }, "created_at": "..." } ]
}
```

**`GET /reports/settlement/:traderId`** (Any; trader own only):
```json
{
  "trader": { "id": 1, "name": "Ali Traders", "phone": "0300-1111111" },
  "lots": [], "bills": [], "payments": [], "gate_passes": [],
  "balance": { "billed": 60000, "paid": 10000, "unpaid": 50000, "stock_value": 50000 }
}
```

**`GET /events/verify`** (owner): `{ "valid": true, "count": 12 }`, or `{ "valid": false, "broken_at": 7 }` if history was altered.

Common errors on these: `404 Lot not found`, `404 Trader not found`, `403 Not your lot`, `403 Not your account`.

---

## 8. Event history format

Each event has `id, lot_id, event_type, payload (JSON), created_by, created_at, prev_hash, hash`.

| `event_type` | Saved when | `payload` |
|---|---|---|
| `LOT_INTAKE` | Lot created | `trader_id, crop_id, chamber_id, crates, declared_value` |
| `READING` | Reading accepted (one per affected lot) | `chamber_id, temperature, recorded_at, out_of_range, hours_added, exposure_hours` |
| `ALERT` | Level gets worse | `level, exposure_hours, tolerance_hours` |
| `BILL` | Bill stored | `bill_id, trader_id, amount, breakdown` |
| `PAYMENT` | Payment recorded | `payment_id, trader_id, amount, method` |
| `GATE_PASS_BLOCKED` | Pass refused | `crates, unpaid_bill, remaining_value, min_payment` |
| `WITHDRAWAL` | Crates released | `crates` |
| `OWNER_OVERRIDE` | Owner overrides | `reason, unpaid_bill, remaining_value` |
| `GATE_PASS_ALLOWED` | Pass issued | `crates, gate_pass_id, overridden` |

To save an event from backend code:
```js
const { recordEvent } = require('../services/events');
recordEvent(lotId, 'EVENT_TYPE', { any: 'json' }, req.user.id);
```

---

## 9. Testing

**Setup:** `npm run seed`, then `npm run dev`. To reset to a clean state at any time, stop the server, run `npm run seed`, and start again.

**Tool:** Postman or Thunder Client.
1. `POST /auth/login` with a login body, copy the `token`.
2. On other requests, set Authorization to **Bearer Token** and paste it.
3. For CSV upload: Body, form-data, key `file`, change type from Text to **File**.

**Timestamps:** the sample lot was taken in 10 days ago. Reading times must be after intake, not in the future, and oldest first. Generate one with:
```bash
node -e "console.log(new Date(Date.now() - 9*86400000).toISOString())"
```
(change `9` to 8, 7, ... for later readings).

**Test cases** (fresh seed; chamber 1 and lot 1 are from the seed):

| # | Test | Expected |
|---|---|---|
| A1 | Login with a wrong password | `401` |
| A2 | `GET /lots` with no token | `401 Login required` |
| A3 | Login as `trader1`, `POST /payments` | `403` |
| A4 | Login as `trader1`, `GET /reports/settlement/2` | `403 Not your account` |
| F1-1 | `POST /lots` crop 2 (Apple) in chamber 1 | `400 This chamber does not accept this crop` |
| F1-2 | `POST /lots` crop 1, chamber 1, crates 450 | `400 Not enough space. Free crates: 400` |
| F1-3 | `POST /lots` crop 1, chamber 3, crates 20, value 20000, trader 1 | `201` with id |
| F1-4 | crates `0`, `-5` or `2.5` | `400 Crates must be a whole number above 0` |
| F2-1 | Reading chamber 1, 9 days ago, 6 °C | `201`, exposure 0, NORMAL |
| F2-2 | Then 8 days ago, 12 °C | exposure 24, `WARNING`, an ALERT event |
| F2-3 | Then 7 days ago, 12 °C | exposure 48, `CRITICAL` |
| F2-4 | Repeat F2-3 | `400 Duplicate reading for this chamber and time` |
| F2-5 | temperature `"abc"` / `200` | `400` (not a number / outside range) |
| F2-6 | chamber_id `99` | `400 Unknown chamber` |
| F2-7 | recorded_at 2 days ahead | `400 Date is in the future` |
| F2-8 | A reading older than the latest saved one | `400 Older than the latest saved reading...` |
| F2-9 | Upload the CSV from Section 7 (use valid dates) | Accepted and rejected rows listed with reasons |
| F2-10 | Reading exactly 4 °C or 8 °C | In range, no exposure added |
| F3-1 | `GET /traders/1/balance` | billed 60000, paid 0, unpaid 60000, stock_value 100000 |
| F3-2 | `POST /gatepass/issue` lot 1, 50 crates | `403`, unpaid 60000, remaining 50000, min_payment 10000 |
| F3-3 | `POST /payments` trader 1, amount 10000, then issue again | `201 allowed: true`; lot 1 now has 50 crates |
| F3-4 | Issue 500 crates | `400 Only N crates remain in this lot` |
| F3-5 | Fresh seed, issue with `override_reason` as `clerk1` | `403 Only the owner can override a block` |
| F3-6 | As `owner1`, reason `"ok"` | `400 Please give a proper reason for the override` |
| F3-7 | As `owner1`, proper reason | `201 overridden: true`; history has `OWNER_OVERRIDE` |
| F3-8 | Payment amount `0` | `400` |
| F5-1 | `GET /lots/1/history` | Events in order, each with a hash |
| F5-2 | `GET /reports/spoilage/1` after F2-1 to F2-3 | Exposure 48, CRITICAL, readings and alerts listed |
| F5-3 | As `owner1`, `GET /events/verify` | `valid: true` |
| F5-4 | As `clerk1`, `GET /events/verify` | `403` |
| F5-5 | In DB Browser for SQLite, edit or delete a row in `events` | Refused: `events are append-only` |

**Before submission:** clone into a new empty folder, follow Section 1 exactly, and confirm the app starts, `npm run seed` works, and all tests above pass (keep screenshots as evidence).

---

## 10. Troubleshooting

| Problem | Fix |
|---|---|
| `npm install` fails on `better-sqlite3` | Use Node.js LTS (20 or 22), delete `node_modules` and `package-lock.json`, reinstall |
| `Cannot find module` | Run `npm install`; check file and folder names match Section 2 |
| Port 5000 in use | Set `PORT=5001` in `.env` and tell the frontend developer |
| CORS error in the frontend | Make sure the backend is running |
| Every request is `401` | Token missing or expired. Log in again |
| `secretOrPrivateKey must have a value` | `.env` is missing or `JWT_SECRET` is empty |
| Data is messy after testing | Stop the server, run `npm run seed` |
| All CSV rows say `Unknown chamber` | Header must be exactly `chamber_id,recorded_at,temperature` |
| CSV rows rejected as older than latest | Put rows oldest first |
| `500 Server error` | Read the real error in the terminal running the server |

**Known limitations:** unpaid bill (U) is per trader, not per lot. A non-existent `trader_id` in `POST /lots`, `/bills` or `/payments` returns a generic `500` instead of a clear `400`. Exposure uses the time between readings (capped at 24 h), not continuous sensor data. Users exist only through the seed script. Sample passwords and crop ranges are for demonstration only.

**Team:** Narmeen Fatima (PM), Usaid Rauf (Backend), Amna Siddiqui (Frontend), Faiza Ilyas (UI/UX), Faique Mustafa (QA).
