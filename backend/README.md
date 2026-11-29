# Zakhira-e-Kisaan: Backend

Backend (REST API) for **Zakhira-e-Kisaan**, a cold-storage management system for small and medium cold storages in Pakistan. It replaces paper registers and parchis with one system that enforces chamber capacity, crop compatibility, temperature exposure alerts, and payment-controlled Gate Passes.

Software Construction PBL | BESE-30ABC | Fall 2026

| Item | Detail |
|---|---|
| Backend developer | Usaid Rauf |
| Runtime | Node.js (LTS 20 or 22) |
| Framework | Express |
| Database | SQLite (single file, via `better-sqlite3`) |
| Authentication | JWT (JSON Web Token) with role-based access |
| Default address | `http://localhost:5000` |

---

## Table of contents

1. [What the backend does](#1-what-the-backend-does)
2. [Requirements](#2-requirements)
3. [Quick start](#3-quick-start)
4. [Configuration (.env)](#4-configuration-env)
5. [npm scripts](#5-npm-scripts)
6. [Running together with the frontend](#6-running-together-with-the-frontend)
7. [Project structure and module details](#7-project-structure-and-module-details)
8. [Sample data and logins](#8-sample-data-and-logins)
9. [Authentication and roles](#9-authentication-and-roles)
10. [Data formats and conventions](#10-data-formats-and-conventions)
11. [Database schema](#11-database-schema)
12. [Business rules by feature](#12-business-rules-by-feature)
13. [API reference](#13-api-reference)
14. [Validations summary](#14-validations-summary)
15. [Event history (F5) format](#15-event-history-f5-format)
16. [How to test everything](#16-how-to-test-everything)
17. [Troubleshooting](#17-troubleshooting)
18. [Git workflow and release](#18-git-workflow-and-release)
19. [Known limitations](#19-known-limitations)

---

## 1. What the backend does

The backend stores all data and enforces all rules. The React frontend only displays screens and sends requests to this API.

| Feature | Backend responsibility |
|---|---|
| Foundation | Express server, database, login, role-based access, APIs |
| **F1** Crate intake and chamber allocation | Provides crops, chambers, traders and lots APIs. Re-checks crop compatibility and capacity on the server. (Screens are built by the frontend.) |
| **F2** Temperature logging and exposure alerts | Validates readings (manual and CSV), calculates exposure hours per lot, raises NORMAL / WARNING (50%) / CRITICAL (100%) levels, rejects invalid and duplicate readings |
| **F3** Payments and Gate Pass control | Records bills and payments, calculates unpaid bill (U) and remaining stock value (V), blocks Gate Pass when U > V, computes minimum payment, supports owner override with a recorded reason |
| **F4** Storage billing | The billing calculation (flat/slab rates, late penalty) is done on the frontend. The backend **stores** the finished bill and its breakdown and uses it for F3 |
| **F5** Permanent history and reports | Append-only, hash-chained event log; data for lot history, spoilage and settlement reports (PDF/CSV export is done on the frontend) |

---

## 2. Requirements

- **Node.js LTS** (version 20 or 22). Check with `node -v`.
- **npm** (comes with Node.js). Check with `npm -v`.
- **Git**.
- Recommended for testing: **Postman** or the VS Code extension **Thunder Client**.
- Optional: **DB Browser for SQLite** (sqlitebrowser.org) to look inside the database file.

No separate database server is needed. SQLite stores everything in one file named `zakhira.db`.

---

## 3. Quick start

```bash
# 1. Get the code
git clone https://github.com/YOUR-USERNAME/zakhira-e-kisaan.git
cd zakhira-e-kisaan/backend

# 2. Install dependencies
npm install

# 3. Create your settings file
#    Windows (Command Prompt):  copy .env.example .env
#    Mac / Linux:               cp .env.example .env
#    Then open .env and set JWT_SECRET to any long random text.

# 4. Create the database with sample data
npm run seed

# 5. Start the server
npm start
```

You should see:

```
Backend running on http://localhost:5000
```

Verify it works by opening `http://localhost:5000/api/health` in a browser. Expected:

```json
{ "ok": true }
```

For development with automatic restart on file changes, use `npm run dev` instead of `npm start`.

> **Re-running the seed deletes the existing database file** and rebuilds it. Use it any time you want a clean state.

---

## 4. Configuration (.env)

Create `backend/.env` by copying `backend/.env.example`. **Never commit `.env`** (it is in `.gitignore`).

| Variable | Required | Default | Meaning |
|---|---|---|---|
| `PORT` | No | `5000` | Port the server listens on |
| `JWT_SECRET` | **Yes** | none | Secret used to sign login tokens. Use a long random text. If it is missing, login will fail |
| `DB_FILE` | No | `backend/zakhira.db` | Path of the SQLite database file |

Example `.env`:

```
PORT=5000
JWT_SECRET=change-this-to-any-long-random-text
```

---

## 5. npm scripts

Run these inside the `backend` folder.

| Command | What it does |
|---|---|
| `npm install` | Installs all dependencies |
| `npm start` | Starts the server (`node src/server.js`) |
| `npm run dev` | Starts the server and restarts automatically when files change (`node --watch src/server.js`) |
| `npm run seed` | Deletes the old database file and creates a fresh one with sample data |

---

## 6. Running together with the frontend

The project has two parts that must both be running:

| Part | Folder | Typical address |
|---|---|---|
| Backend (this) | `backend/` | `http://localhost:5000` |
| React frontend | `frontend/` | `http://localhost:5173` (Vite) or `http://localhost:3000` |

1. Open **terminal 1**: `cd backend`, then `npm run seed` (first time only), then `npm start`.
2. Open **terminal 2**: `cd frontend`, then `npm install` (first time only), then `npm run dev` (or `npm start`, depending on the frontend setup).
3. Open the frontend address in a browser and log in with a sample login from [Section 8](#8-sample-data-and-logins).

The frontend must send API requests to `http://localhost:5000/api/...`. CORS is enabled for all origins, so the frontend can run on any port.

---

## 7. Project structure and module details

```
backend/
  .env                 Your private settings (not committed)
  .env.example         Template for .env
  package.json         Dependencies and scripts
  README.md            This file
  API.md               (optional) endpoint examples
  zakhira.db           Database file, created by the seed (not committed)
  src/
    server.js          Starts the server
    app.js             Express app, middleware and route mounting
    db.js              Opens the database and creates tables
    schema.sql         All tables, constraints and triggers
    seed.js            Builds a fresh database with sample data
    middleware/
      auth.js          requireAuth and requireRole
    services/
      events.js        recordEvent and verifyChain (F5 foundation)
      exposure.js      Reading validation and exposure calculation (F2)
      gatepass.js      Balance and Gate Pass decision logic (F3)
    routes/
      auth.js          Login and current user
      lots.js          Traders, crops, chambers, lots (F1 support)
      readings.js      Manual readings, CSV upload, exposure lookup (F2)
      billing.js       Bills, payments, balance (F4 storage, F3 inputs)
      gatepass.js      Gate Pass check and issue (F3)
      reports.js       History, spoilage, settlement, chain verification (F5)
```

### Dependencies

| Package | Purpose |
|---|---|
| `express` | Web server and routing |
| `cors` | Allows the React app (another port) to call the API |
| `dotenv` | Loads settings from `.env` |
| `better-sqlite3` | SQLite database access |
| `bcryptjs` | Password hashing |
| `jsonwebtoken` | Creating and verifying login tokens |
| `multer` | Receiving the uploaded CSV file (kept in memory) |
| `csv-parse` | Parsing CSV text into rows |

### Module details

**`server.js`** loads `.env`, imports the app, and listens on `PORT`.

**`app.js`** adds `cors()` and `express.json()` (so request bodies in JSON are understood), defines `GET /api/health`, mounts all route files under `/api` (login under `/api/auth`), and adds a final error handler that returns `500 { "error": "Server error" }` for unexpected errors.

**`db.js`** opens the SQLite file, turns on foreign key checking (`PRAGMA foreign_keys = ON`) and runs `schema.sql` on startup. Every table uses `CREATE TABLE IF NOT EXISTS`, so starting the server never erases data.

**`middleware/auth.js`**
- `requireAuth`: reads the `Authorization: Bearer <token>` header, verifies the token, and puts the user (`id`, `username`, `role`, `trader_id`) in `req.user`. Returns `401` if missing, invalid or expired.
- `requireRole(...roles)`: returns `403` if the logged-in user's role is not in the list.

**`services/events.js`**
- `recordEvent(lotId, type, data, userId)`: the single function every feature uses to write to the permanent history. It computes the hash chain value and inserts one row.
- `verifyChain()`: recomputes every hash in order and reports whether the history was altered.

**`services/exposure.js`** (F2)
- `validateReading(reading)`: returns an error text or `null`.
- `applyReading(reading, source, userId)`: runs inside a database transaction. Validates, saves the reading, updates exposure and level for every affected lot, and records `READING` and `ALERT` events. Returns `{ ok: true, affected: [...] }` or `{ ok: false, reason }`. If anything fails in the middle, the transaction is rolled back so no half-saved data remains.

**`services/gatepass.js`** (F3)
- `getTraderBalance(traderId)`: returns `{ billed, paid, unpaid, stock_value }`.
- `evaluate(lotId, crates)`: decides allow or block without changing any data. Throws an error for bad input.

---

## 8. Sample data and logins

`npm run seed` creates the following.

### Users

| Username | Password | Role | Linked trader |
|---|---|---|---|
| `clerk1` | `clerk123` | clerk | none |
| `owner1` | `owner123` | owner | none |
| `trader1` | `trader123` | trader | Ali Traders (id 1) |

> These are demonstration passwords for the project only. Change them for any real use.

### Crops (sample values)

| id | Name | Min temp (°C) | Max temp (°C) | Tolerance (hours) |
|---|---|---|---|---|
| 1 | Potato | 4 | 8 | 48 |
| 2 | Apple | 0 | 4 | 36 |
| 3 | Kinnow | 4 | 8 | 24 |

### Chambers

| id | Name | Capacity (crates) | Accepted crops |
|---|---|---|---|
| 1 | Chamber A | 500 | Potato, Kinnow |
| 2 | Chamber B | 300 | Apple |
| 3 | Chamber C | 400 | Potato, Apple, Kinnow |

### Traders

| id | Name | Phone |
|---|---|---|
| 1 | Ali Traders | 0300-1111111 |
| 2 | Bashir and Sons | 0300-2222222 |

### Sample lot, bill and events

| Item | Value |
|---|---|
| Lot 1 | Ali Traders, 100 crates of Potato in Chamber A, declared value PKR 100,000, taken in **10 days before the seed was run** |
| Bill 1 | PKR 60,000 for trader 1 (nothing paid yet) |
| History | One `LOT_INTAKE` and one `BILL` event |

This set-up lets you demonstrate a **blocked Gate Pass** immediately: withdrawing 50 crates gives V = 50,000 and U = 60,000, so the pass is blocked and the minimum payment is 10,000.

---

## 9. Authentication and roles

### How login works

1. Send `POST /api/auth/login` with a username and password.
2. The server replies with a `token`.
3. For every other request, send the header:

```
Authorization: Bearer <token>
```

Tokens expire after **8 hours**. After that, log in again.

### Role permissions

| Capability | clerk | owner | trader |
|---|:-:|:-:|:-:|
| Login, view crops and chambers | Yes | Yes | Yes |
| View and add traders | Yes | Yes | No |
| Create lots (intake) | Yes | Yes | No |
| View lots, lot details, exposure, history, reports | All | All | **Own lots only** |
| Enter readings (manual and CSV) | Yes | Yes | No |
| Record bills and payments | Yes | Yes | No |
| View trader balance | Any | Any | **Own only** |
| Check and issue Gate Pass | Yes | Yes | No |
| **Override** a blocked Gate Pass | No | **Yes** | No |
| Verify history integrity | No | **Yes** | No |

---

## 10. Data formats and conventions

| Topic | Convention |
|---|---|
| Request and response body | JSON. Send header `Content-Type: application/json` (except CSV upload, which is `multipart/form-data`) |
| Dates and times | ISO 8601, ideally UTC, for example `2026-11-20T08:00:00Z`. The server stores them as UTC ISO strings like `2026-11-20T08:00:00.000Z` |
| Temperature | Number in degrees Celsius, for example `6.5` |
| Money | Plain number in PKR (rupees), for example `60000` or `1250.5`. No currency symbol, no commas |
| Crates | Whole number greater than 0 |
| IDs | Whole numbers returned by the database |
| Success status | `200` OK, `201` created |
| Error body | Always `{ "error": "Human readable message" }` |

### Status codes used

| Code | Meaning |
|---|---|
| 200 | OK |
| 201 | Created |
| 400 | Bad or invalid input (message explains why) |
| 401 | Not logged in, wrong password, or token invalid/expired |
| 403 | Logged in but not allowed (role or ownership), or Gate Pass blocked |
| 404 | Lot or trader not found |
| 500 | Unexpected server error |

### Alert levels

| Level | Condition (exposure / tolerance) |
|---|---|
| `NORMAL` | below 50% |
| `WARNING` | 50% or more, below 100% |
| `CRITICAL` | 100% or more |

### CSV format (temperature upload)

File type: `.csv`, UTF-8 text. The **first row must be the header**:

```csv
chamber_id,recorded_at,temperature
1,2026-11-20T08:00:00Z,6.0
1,2026-11-21T08:00:00Z,12.5
1,2026-11-21T08:00:00Z,12.5
1,2026-11-22T08:00:00Z,abc
```

Rules:
- Columns are exactly `chamber_id`, `recorded_at`, `temperature`.
- Rows must be **oldest first** (a reading older than the latest saved reading of that chamber is rejected).
- Empty lines are skipped; spaces around values are trimmed.
- Each row is validated independently. One bad row does not stop the others.
- Row numbers in the response count the header as row 1, so the first data row is **row 2**.

Result of the example above (assuming a lot is in chamber 1 and the dates are after its intake): row 2 accepted, row 3 rejected as duplicate, row 4 rejected as not a number.

---

## 11. Database schema

Defined in `src/schema.sql`. Foreign keys are enforced.

### `users`
| Column | Type | Notes |
|---|---|---|
| id | integer PK | auto |
| username | text | required, unique |
| password_hash | text | bcrypt hash, never the real password |
| role | text | one of `clerk`, `owner`, `trader` |
| trader_id | integer | links a `trader` user to `traders.id` |

### `traders`
| Column | Type | Notes |
|---|---|---|
| id | integer PK | |
| name | text | required |
| phone | text | optional |

### `crops`
| Column | Type | Notes |
|---|---|---|
| id | integer PK | |
| name | text | required, unique |
| min_temp | real | lowest safe temperature (°C) |
| max_temp | real | highest safe temperature (°C) |
| tolerance_hours | real | hours outside the range the crop can tolerate |

### `chambers`
| Column | Type | Notes |
|---|---|---|
| id | integer PK | |
| name | text | required, unique |
| capacity_crates | integer | total crates the chamber holds |

### `chamber_crops`
Which crops each chamber accepts. Primary key is (`chamber_id`, `crop_id`).

### `lots`
| Column | Type | Notes |
|---|---|---|
| id | integer PK | |
| trader_id | integer | owner of the lot |
| crop_id | integer | |
| chamber_id | integer | |
| crates_in | integer | crates originally received |
| crates_remaining | integer | decreases with each allowed Gate Pass |
| declared_value | real | total value of the lot in PKR |
| intake_at | text | ISO date-time of intake |
| season_end_date | text | optional, for late-pickup penalty (used by billing) |
| exposure_hours | real | running total, default 0 |
| alert_level | text | `NORMAL` (default), `WARNING` or `CRITICAL` |

### `readings`
| Column | Type | Notes |
|---|---|---|
| id | integer PK | |
| chamber_id | integer | |
| recorded_at | text | ISO date-time |
| temperature | real | °C |
| source | text | `MANUAL` or `CSV` |

Unique on (`chamber_id`, `recorded_at`), so duplicates cannot be saved.

### `bills`
| Column | Type | Notes |
|---|---|---|
| id | integer PK | |
| trader_id | integer | |
| lot_id | integer | optional |
| amount | real | PKR |
| breakdown | text | JSON text showing how the bill was worked out |
| created_at | text | |

### `payments`
| Column | Type | Notes |
|---|---|---|
| id | integer PK | |
| trader_id | integer | |
| lot_id | integer | optional |
| amount | real | must be greater than 0 (database check) |
| method | text | optional, for example `cash` |
| recorded_by | integer | user id |
| created_at | text | |

### `gate_passes`
| Column | Type | Notes |
|---|---|---|
| id | integer PK | |
| lot_id | integer | |
| crates | integer | crates requested |
| status | text | `ALLOWED` or `BLOCKED` |
| unpaid_bill | real | U at the time of the decision |
| remaining_value | real | V at the time of the decision |
| min_payment | real | 0 if allowed |
| override_reason | text | set only for owner overrides |
| issued_by | integer | user id |
| created_at | text | |

### `events` (permanent history)
| Column | Type | Notes |
|---|---|---|
| id | integer PK | |
| lot_id | integer | null for events not tied to one lot |
| event_type | text | see [Section 15](#15-event-history-f5-format) |
| payload | text | JSON text |
| created_by | integer | user id |
| created_at | text | ISO date-time |
| prev_hash | text | hash of the previous event (`GENESIS` for the first) |
| hash | text | this event's hash |

Two database **triggers** block every `UPDATE` and `DELETE` on this table with the message `events are append-only`.

---

## 12. Business rules by feature

### F1: Crate intake and chamber allocation (server-side checks)

A lot can be created only when:
1. `trader_id`, `crop_id`, `chamber_id` are all given.
2. `crates` is a whole number greater than 0.
3. `declared_value` is greater than 0.
4. The chamber **accepts the crop** (row exists in `chamber_crops`).
5. The chamber has **enough free space**.

Free space of a chamber = `capacity_crates` minus the sum of `crates_remaining` of all lots in it. (When crates leave through a Gate Pass, space becomes free again.)

On success a `LOT_INTAKE` event is recorded.

### F2: Temperature logging and exposure alerts

**Reading validation** (in this order; the first failure is reported):

| Check | Error message |
|---|---|
| Chamber exists | `Unknown chamber` |
| Temperature is a number (not empty, not text) | `Temperature is not a number` |
| Temperature between -30 and 60 °C | `Temperature outside possible range (-30 to 60)` |
| Date-time is valid | `Invalid date or time` |
| Date-time not more than 1 hour in the future | `Date is in the future` |
| Same chamber and time not already saved | `Duplicate reading for this chamber and time` |
| Not older than the latest saved reading of that chamber | `Older than the latest saved reading of this chamber` |

**Exposure calculation** for each accepted reading. It applies to every lot that is in that chamber, still has crates remaining, and was taken in at or before the reading time:

1. `start` = the later of (previous reading time of this chamber) and (lot intake time).
2. `gap` = hours between `start` and this reading, never below 0 and **capped at 24 hours**.
3. If the temperature is outside the crop's `min_temp` to `max_temp`, add `gap` to the lot's `exposure_hours`. Otherwise add nothing.
4. `level` = by `exposure_hours / tolerance_hours` (below 50% NORMAL, 50% or more WARNING, 100% or more CRITICAL).
5. The lot's `exposure_hours` and `alert_level` are updated. A `READING` event is recorded for each affected lot.
6. An `ALERT` event is recorded **only when the level gets worse** (NORMAL to WARNING, WARNING to CRITICAL, or NORMAL to CRITICAL). Repeated readings at the same level do not create repeated alerts.

Worked example (Potato: 4 to 8 °C, tolerance 48 h):

| Reading time | Temp | Gap | In range? | Exposure | Level |
|---|---|---|---|---|---|
| Day 1, 08:00 | 6 °C | 24 h from intake | Yes | 0 h | NORMAL |
| Day 2, 08:00 | 12 °C | 24 h | No | 24 h (50%) | WARNING |
| Day 3, 08:00 | 12 °C | 24 h | No | 48 h (100%) | CRITICAL |

### F3: Payments, partial withdrawal and Gate Pass

Definitions:
- **U (unpaid bill)** = all bills of the trader minus all payments of the trader.
- **V (remaining stock value after this withdrawal)** = for every lot of the trader: `(crates remaining after the withdrawal / crates_in) x declared_value`, added together. The lot being withdrawn from uses `crates_remaining - crates requested`.
- **Block rule:** if **U > V**, the Gate Pass is **BLOCKED**.
- **Minimum payment** = `ceil(U - V)` when blocked, otherwise 0. After paying it, the pass is allowed.
- Cannot withdraw more crates than `crates_remaining`.
- **Owner override:** only the `owner` role may release a blocked pass, by sending `override_reason` (at least 5 characters). The reason is stored in the gate pass and in the `OWNER_OVERRIDE` event.

Worked example: lot of 100 crates worth 100,000; bill 60,000; nothing paid; withdraw 50 crates. V = 50/100 x 100,000 = 50,000. U = 60,000. U > V, so blocked, minimum payment 10,000. After a payment of 10,000: U = 50,000, not greater than V, so allowed.

Every decision is saved: blocked attempts as a `BLOCKED` gate pass with a `GATE_PASS_BLOCKED` event; allowed ones update `crates_remaining` and record `WITHDRAWAL` and `GATE_PASS_ALLOWED` (plus `OWNER_OVERRIDE` if overridden) in one transaction.

### F4: Storage billing (storage only)

The billing calculation (flat or slab rates, late-pickup penalty) is done by the frontend. It sends the finished bill to `POST /api/bills`. The backend stores `amount` and the `breakdown` JSON, records a `BILL` event, and uses `amount` as part of U for F3.

### F5: Permanent history and reports

- Every feature writes to the `events` table only through `recordEvent`.
- Each event stores the hash of the previous event, forming a **hash chain**. Hash = SHA-256 of `previous_hash + lot_id (empty text if none) + event_type + payload_text + created_at`. The first event uses the text `GENESIS` as its previous hash.
- Database triggers refuse updates and deletes.
- `GET /api/events/verify` recomputes the chain and reports the first broken event, if any.
- Spoilage and settlement report **data** is provided as JSON. PDF and CSV export is built by the frontend.

---

## 13. API reference

Base URL: `http://localhost:5000/api`

Legend: **Auth** column shows who may call it. "Any" means any logged-in user.

| Method | Path | Auth |
|---|---|---|
| GET | `/health` | none |
| POST | `/auth/login` | none |
| GET | `/auth/me` | Any |
| GET | `/crops` | Any |
| GET | `/traders` | clerk, owner |
| POST | `/traders` | clerk, owner |
| GET | `/chambers` | Any |
| GET | `/chambers/compatible` | Any |
| POST | `/lots` | clerk, owner |
| GET | `/lots` | Any (trader sees own) |
| GET | `/lots/:id` | Any (trader own only) |
| POST | `/readings` | clerk, owner |
| POST | `/readings/csv` | clerk, owner |
| GET | `/readings` | clerk, owner |
| GET | `/lots/:id/exposure` | Any (trader own only) |
| POST | `/bills` | clerk, owner |
| POST | `/payments` | clerk, owner |
| GET | `/traders/:id/balance` | Any (trader own only) |
| POST | `/gatepass/check` | clerk, owner |
| POST | `/gatepass/issue` | clerk, owner (override: owner) |
| GET | `/lots/:id/history` | Any (trader own only) |
| GET | `/reports/spoilage/:lotId` | Any (trader own only) |
| GET | `/reports/settlement/:traderId` | Any (trader own only) |
| GET | `/events/verify` | owner |

### Health

`GET /api/health`
```json
{ "ok": true }
```

### Authentication

**`POST /api/auth/login`**

Request:
```json
{ "username": "clerk1", "password": "clerk123" }
```
Response `200`:
```json
{
  "token": "eyJhbGciOi...",
  "user": { "id": 1, "username": "clerk1", "role": "clerk", "trader_id": null }
}
```
Errors: `401 { "error": "Wrong username or password" }`

**`GET /api/auth/me`** returns the logged-in user: `{ "id": 1, "username": "clerk1", "role": "clerk", "trader_id": null, "iat": ..., "exp": ... }`.

### Crops, traders, chambers (F1 support)

**`GET /api/crops`**
```json
[ { "id": 1, "name": "Potato", "min_temp": 4, "max_temp": 8, "tolerance_hours": 48 } ]
```

**`GET /api/traders`** returns `[ { "id": 1, "name": "Ali Traders", "phone": "0300-1111111" } ]`.

**`POST /api/traders`**

Request: `{ "name": "New Trader", "phone": "0300-3333333" }` (`phone` optional)
Response `201`: `{ "id": 3, "name": "New Trader", "phone": "0300-3333333" }`
Errors: `400 Trader name is required`

**`GET /api/chambers`**
```json
[ { "id": 1, "name": "Chamber A", "capacity_crates": 500, "free_crates": 400, "crop_ids": [1, 3] } ]
```

**`GET /api/chambers/compatible?crop_id=1&crates=80`**

Returns only chambers that accept the crop **and** have at least `crates` free space:
```json
[ { "id": 1, "name": "Chamber A", "capacity_crates": 500, "free_crates": 400 } ]
```
An empty list `[]` means no chamber fits.

### Lots

**`POST /api/lots`**

Request:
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
(`season_end_date` is optional.)

Response `201`: `{ "id": 2 }`

| Status | Error message |
|---|---|
| 400 | `Trader, crop and chamber are required` |
| 400 | `Crates must be a whole number above 0` |
| 400 | `Declared value must be above 0` |
| 400 | `This chamber does not accept this crop` |
| 400 | `Not enough space. Free crates: N` |

**`GET /api/lots`** returns all lots (a trader sees only their own), with extra fields `crop_name` and `trader_name`.

**`GET /api/lots/:id`** returns one lot row. Errors: `404 Lot not found`, `403 Not your lot`.

Lot object fields: `id, trader_id, crop_id, chamber_id, crates_in, crates_remaining, declared_value, intake_at, season_end_date, exposure_hours, alert_level`.

### Temperature readings (F2)

**`POST /api/readings`** (manual entry)

Request:
```json
{ "chamber_id": 1, "recorded_at": "2026-11-21T08:00:00Z", "temperature": 12.5 }
```
Response `201`:
```json
{
  "ok": true,
  "affected": [ { "lot_id": 1, "exposure_hours": 24, "level": "WARNING" } ]
}
```
`affected` is an empty list if no lot is in the chamber at that time (the reading is still saved).
Errors: `400 { "error": "<reason from the validation table in Section 12>" }`

**`POST /api/readings/csv`** (CSV upload)

Request: `multipart/form-data` with one file field named **`file`**.
Response `200`:
```json
{
  "total": 3,
  "accepted_count": 1,
  "rejected_count": 2,
  "accepted": [ { "row": 2, "affected": [ { "lot_id": 1, "exposure_hours": 0, "level": "NORMAL" } ] } ],
  "rejected": [
    { "row": 3, "reason": "Duplicate reading for this chamber and time" },
    { "row": 4, "reason": "Temperature is not a number" }
  ]
}
```
Errors: `400 Please upload a CSV file in the field named file`, `400 The file is not a valid CSV`.

**`GET /api/readings?chamber_id=1`** returns the latest 100 readings of that chamber (newest first):
```json
[ { "id": 5, "chamber_id": 1, "recorded_at": "2026-11-21T08:00:00.000Z", "temperature": 12.5, "source": "MANUAL" } ]
```

**`GET /api/lots/:id/exposure`**
```json
{ "exposure_hours": 24, "tolerance_hours": 48, "percent": 50, "level": "WARNING" }
```

### Bills and payments

**`POST /api/bills`** (called by the billing screen with the finished bill)

Request:
```json
{
  "trader_id": 1,
  "lot_id": 1,
  "amount": 60000,
  "breakdown": { "rate_type": "flat", "rate": 500, "crates": 100, "storage": 50000, "late_penalty": 10000 }
}
```
`lot_id` and `breakdown` are optional; `breakdown` can be any JSON object. Response `201`: `{ "id": 2 }`.
Errors: `400 trader_id and an amount above 0 are required`.

**`POST /api/payments`**

Request:
```json
{ "trader_id": 1, "lot_id": 1, "amount": 10000, "method": "cash" }
```
(`lot_id` and `method` optional.)
Response `201`:
```json
{ "id": 1, "balance": { "billed": 60000, "paid": 10000, "unpaid": 50000, "stock_value": 100000 } }
```
Errors: `400 trader_id and an amount above 0 are required`.

**`GET /api/traders/:id/balance`**
```json
{ "billed": 60000, "paid": 10000, "unpaid": 50000, "stock_value": 100000 }
```
`stock_value` is the current value of all crates still stored by the trader. Error: `403 Not your account`.

### Gate Pass (F3)

**`POST /api/gatepass/check`** shows the decision without changing anything.

Request: `{ "lot_id": 1, "crates": 50 }`
Response `200`:
```json
{ "allowed": false, "unpaid_bill": 60000, "remaining_value": 50000, "min_payment": 10000 }
```
Errors `400`: `Lot not found`, `Crates must be a whole number above 0`, `Only N crates remain in this lot`.

**`POST /api/gatepass/issue`** releases crates if allowed.

Request:
```json
{ "lot_id": 1, "crates": 50, "override_reason": "Owner approved: trader is a long-time client" }
```
(`override_reason` only when the owner overrides a block.)

| Situation | Status | Body |
|---|---|---|
| Allowed | 201 | `{ "allowed": true, "overridden": false, "gate_pass_id": 3 }` |
| Blocked, no override | 403 | `{ "allowed": false, "unpaid_bill": 60000, "remaining_value": 50000, "min_payment": 10000 }` |
| Override by owner | 201 | `{ "allowed": true, "overridden": true, "gate_pass_id": 4 }` |
| Override by clerk | 403 | `{ "error": "Only the owner can override a block" }` |
| Override reason shorter than 5 characters | 400 | `{ "error": "Please give a proper reason for the override" }` |
| Bad input | 400 | `{ "error": "..." }` (same messages as `check`) |

Note: a blocked attempt returns `403` with `allowed: false`. The frontend should read the body and show the minimum payment.

### History and reports (F5)

**`GET /api/lots/:id/history`**
```json
{
  "lot": { "id": 1, "crop_name": "Potato", "trader_name": "Ali Traders", "...": "..." },
  "events": [
    {
      "id": 1,
      "event_type": "LOT_INTAKE",
      "payload": { "trader_id": 1, "crop_id": 1, "chamber_id": 1, "crates": 100, "declared_value": 100000 },
      "created_at": "2026-11-17T09:00:00.000Z",
      "hash": "a3f9..."
    }
  ]
}
```
Events are in the order they happened.

**`GET /api/reports/spoilage/:lotId`** (evidence for spoilage disputes)
```json
{
  "lot": { "...": "lot fields plus crop_name, min_temp, max_temp, tolerance_hours, trader_name" },
  "safe_range": { "min": 4, "max": 8 },
  "exposure_hours": 48,
  "tolerance_hours": 48,
  "alert_level": "CRITICAL",
  "out_of_range_readings": [ { "id": 8, "event_type": "READING", "payload": { "temperature": 12, "out_of_range": true, "hours_added": 24, "exposure_hours": 24 }, "created_at": "...", "hash": "..." } ],
  "alerts": [ { "id": 9, "event_type": "ALERT", "payload": { "level": "WARNING", "exposure_hours": 24, "tolerance_hours": 48 }, "created_at": "...", "hash": "..." } ]
}
```

**`GET /api/reports/settlement/:traderId`**
```json
{
  "trader": { "id": 1, "name": "Ali Traders", "phone": "0300-1111111" },
  "lots": [ ],
  "bills": [ ],
  "payments": [ ],
  "gate_passes": [ ],
  "balance": { "billed": 60000, "paid": 10000, "unpaid": 50000, "stock_value": 50000 }
}
```
Error: `404 Trader not found`, `403 Not your account`.

**`GET /api/events/verify`** (owner only)
```json
{ "valid": true, "count": 12 }
```
or, if history was altered: `{ "valid": false, "broken_at": 7 }`.

---

## 14. Validations summary

| Area | Validation |
|---|---|
| Login | Username must exist and password must match the stored hash; otherwise `401` |
| Token | Must be present, valid and not expired; otherwise `401` |
| Role | Must be allowed for the endpoint; otherwise `403` |
| Trader access | A trader can only see their own lots, balance, history and reports; otherwise `403` |
| Trader name | Required |
| Lot: required ids | `trader_id`, `crop_id`, `chamber_id` |
| Lot: crates | Whole number, greater than 0 |
| Lot: declared value | Greater than 0 |
| Lot: crop compatibility | Chamber must accept the crop |
| Lot: capacity | Crates must not exceed free space |
| Reading: chamber | Must exist |
| Reading: temperature | Numeric, between -30 and 60 |
| Reading: date-time | Valid date, not more than 1 hour in the future |
| Reading: duplicate | Same chamber and time rejected (also enforced by a unique database constraint) |
| Reading: order | Not older than the latest reading of that chamber |
| CSV | A file is required; must be parseable CSV; each row validated independently |
| Bill | `trader_id` required, `amount` greater than 0 |
| Payment | `trader_id` required, `amount` greater than 0 (also a database check) |
| Gate Pass: crates | Whole number greater than 0, not more than `crates_remaining` |
| Gate Pass: payment rule | Blocked when U is greater than V |
| Gate Pass: override | Owner only, reason of at least 5 characters |
| History | Append-only (database triggers) and hash-chained |

---

## 15. Event history (F5) format

Every event row has: `id`, `lot_id`, `event_type`, `payload` (JSON), `created_by`, `created_at`, `prev_hash`, `hash`.

| `event_type` | Recorded when | `payload` fields |
|---|---|---|
| `LOT_INTAKE` | A lot is created | `trader_id, crop_id, chamber_id, crates, declared_value` |
| `READING` | A reading is accepted (one event per affected lot) | `chamber_id, temperature, recorded_at, out_of_range, hours_added, exposure_hours` |
| `ALERT` | A lot's level gets worse | `level, exposure_hours, tolerance_hours` |
| `BILL` | A bill is stored | `bill_id, trader_id, amount, breakdown` |
| `PAYMENT` | A payment is recorded | `payment_id, trader_id, amount, method` |
| `GATE_PASS_BLOCKED` | A pass is refused | `crates, unpaid_bill, remaining_value, min_payment` |
| `WITHDRAWAL` | Crates are released | `crates` |
| `OWNER_OVERRIDE` | Owner overrides a block | `reason, unpaid_bill, remaining_value` |
| `GATE_PASS_ALLOWED` | A pass is issued | `crates, gate_pass_id, overridden` |

**For other developers:** to save an event from any backend code, call

```js
const { recordEvent } = require('../services/events');
recordEvent(lotId, 'EVENT_TYPE', { any: 'json data' }, req.user.id);
```

Use only the event type names above so reports can find them.

---

## 16. How to test everything

### 16.1 Prepare

```bash
cd backend
npm install
npm run seed      # clean sample data
npm run dev       # start the server (leave it running)
```

To reset to a clean state at any time: stop the server, run `npm run seed`, start it again.

### 16.2 Tools

Use **Postman** or **Thunder Client**:
1. Send `POST http://localhost:5000/api/auth/login` with body (type JSON):
   ```json
   { "username": "clerk1", "password": "clerk123" }
   ```
2. Copy the `token` from the response.
3. For every other request, open the **Authorization** tab, choose **Bearer Token**, and paste the token.
4. For the CSV upload, choose **Body, form-data**, set the key to `file`, change its type from Text to **File**, and select your CSV.

To log in as another role, repeat step 1 with `owner1` / `owner123` or `trader1` / `trader123`.

### 16.3 Testing with curl (alternative)

Mac / Linux or Git Bash:
```bash
# Login and copy the token
curl -X POST http://localhost:5000/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"username":"clerk1","password":"clerk123"}'

# Use the token
curl http://localhost:5000/api/lots -H "Authorization: Bearer PASTE_TOKEN_HERE"

# Upload a CSV
curl -X POST http://localhost:5000/api/readings/csv \
  -H "Authorization: Bearer PASTE_TOKEN_HERE" \
  -F "file=@readings.csv"
```
(Windows Command Prompt handles quotes differently. Postman is easier there.)

### 16.4 Getting date-times for tests

The sample lot was taken in 10 days before you ran the seed. Reading times must be **after the lot intake**, **not in the future**, and **oldest first**. Generate timestamps with:

```bash
node -e "console.log(new Date(Date.now() - 9*86400000).toISOString())"
```
Change `9` to the number of days ago you need (8, 7, ...). Use the printed text as `recorded_at`.

### 16.5 Test cases

Test on a freshly seeded database unless a test says otherwise. Chamber 1 and Lot 1 come from the seed data.

**Authentication and roles**

| # | Test | Request | Expected |
|---|---|---|---|
| A1 | Wrong password | `POST /auth/login` with a wrong password | `401`, `Wrong username or password` |
| A2 | Correct login | `POST /auth/login` as `clerk1` | `200`, token and user |
| A3 | No token | `GET /lots` without a token | `401 Login required` |
| A4 | Bad token | `GET /lots` with token `abc` | `401 Invalid or expired token` |
| A5 | Trader cannot pay | Login `trader1`, `POST /payments` | `403 You are not allowed to do this` |
| A6 | Trader sees own lots only | Login `trader1`, `GET /lots` | Only Ali Traders' lots |
| A7 | Trader blocked from other trader's report | Login `trader1`, `GET /reports/settlement/2` | `403 Not your account` |

**F1: intake and allocation (login as clerk1)**

| # | Test | Request body | Expected |
|---|---|---|---|
| F1-1 | List chambers | `GET /chambers` | 3 chambers with `free_crates` (Chamber A shows 400) |
| F1-2 | Compatible chambers | `GET /chambers/compatible?crop_id=2&crates=50` | Chambers B and C |
| F1-3 | Wrong crop | `POST /lots`: crop 2 (Apple), chamber 1 | `400 This chamber does not accept this crop` |
| F1-4 | Over capacity | `POST /lots`: crop 1, chamber 1, crates 450 | `400 Not enough space. Free crates: 400` |
| F1-5 | Valid intake | `POST /lots`: trader 1, crop 1, chamber 3, crates 20, declared_value 20000 | `201 { "id": 2 }` |
| F1-6 | Bad crates | crates `0`, then `-5`, then `2.5` | `400 Crates must be a whole number above 0` each time |
| F1-7 | Bad value | declared_value `0` | `400 Declared value must be above 0` |
| F1-8 | Missing ids | omit `chamber_id` | `400 Trader, crop and chamber are required` |
| F1-9 | Add trader | `POST /traders` `{ "name": "Test" }` | `201` with id |
| F1-10 | Trader without name | `POST /traders` `{}` | `400 Trader name is required` |

**F2: temperature and alerts (login as clerk1; lot 1 is Potato 4 to 8 °C, tolerance 48 h, in chamber 1)**

| # | Test | Body | Expected |
|---|---|---|---|
| F2-1 | Normal reading | chamber 1, 9 days ago, 6 | `201`, lot 1 exposure 0, level NORMAL |
| F2-2 | Warning | chamber 1, 8 days ago, 12 | `201`, exposure 24, level `WARNING` (50%), an `ALERT` event is created |
| F2-3 | Critical | chamber 1, 7 days ago, 12 | `201`, exposure 48, level `CRITICAL` (100%) |
| F2-4 | Check exposure | `GET /lots/1/exposure` | `{ exposure_hours: 48, tolerance_hours: 48, percent: 100, level: "CRITICAL" }` |
| F2-5 | Duplicate | Repeat F2-3 exactly | `400 Duplicate reading for this chamber and time` |
| F2-6 | Text temperature | temperature `"abc"` | `400 Temperature is not a number` |
| F2-7 | Impossible temperature | temperature `200` | `400 Temperature outside possible range (-30 to 60)` |
| F2-8 | Unknown chamber | chamber_id `99` | `400 Unknown chamber` |
| F2-9 | Bad date | recorded_at `"yesterday"` | `400 Invalid date or time` |
| F2-10 | Future date | recorded_at 2 days ahead | `400 Date is in the future` |
| F2-11 | Out of order | A reading older than the latest saved one | `400 Older than the latest saved reading of this chamber` |
| F2-12 | CSV | Upload the CSV from Section 10 with valid dates after the latest reading | Accepted and rejected counts with row numbers and reasons |
| F2-13 | CSV without file | `POST /readings/csv` with no file | `400 Please upload a CSV file in the field named file` |
| F2-14 | Boundary | A reading exactly at 4 and at 8 °C | Treated as **in range** (no exposure added) |
| F2-15 | Readings list | `GET /readings?chamber_id=1` | Newest first, max 100 |

Test F2-2 and F2-3 on a fresh seed, in order. F2-1 must come first (oldest first).

**F3: payments and Gate Pass (fresh seed)**

| # | Test | Request | Expected |
|---|---|---|---|
| F3-1 | Balance | `GET /traders/1/balance` | `{ billed: 60000, paid: 0, unpaid: 60000, stock_value: 100000 }` |
| F3-2 | Check blocked | `POST /gatepass/check` `{ "lot_id": 1, "crates": 50 }` | `allowed: false`, unpaid 60000, remaining 50000, min_payment 10000 |
| F3-3 | Issue blocked | `POST /gatepass/issue` same body | `403`, `allowed: false`; lot 1 still has 100 crates |
| F3-4 | Pay minimum | `POST /payments` `{ "trader_id": 1, "amount": 10000 }` | `201`, balance unpaid 50000 |
| F3-5 | Issue allowed | `POST /gatepass/issue` `{ "lot_id": 1, "crates": 50 }` | `201 allowed: true`; lot 1 now has 50 crates |
| F3-6 | Too many crates | issue 500 crates | `400 Only N crates remain in this lot` |
| F3-7 | Bad crates | crates `0` | `400 Crates must be a whole number above 0` |
| F3-8 | Unknown lot | lot_id `99` | `400 Lot not found` |
| F3-9 | Clerk override | Fresh seed, issue 50 crates with `override_reason` as `clerk1` | `403 Only the owner can override a block` |
| F3-10 | Short reason | As `owner1`, `override_reason` `"ok"` | `400 Please give a proper reason for the override` |
| F3-11 | Owner override | As `owner1`, a proper reason | `201 allowed: true, overridden: true`; history shows `OWNER_OVERRIDE` |
| F3-12 | Boundary U = V | Pay so that U equals V exactly | Allowed (the block is only when U is **greater than** V) |
| F3-13 | Last crates | Withdraw all remaining crates while U > 0 | Blocked (V becomes 0) until U is fully paid |
| F3-14 | Bad payment | amount `0` or negative | `400 trader_id and an amount above 0 are required` |
| F3-15 | Store bill | `POST /bills` `{ "trader_id": 1, "amount": 5000, "breakdown": {} }` | `201`; balance billed increases by 5000 |

**F5: history and reports**

| # | Test | Request | Expected |
|---|---|---|---|
| F5-1 | Lot history | `GET /lots/1/history` | Events in order: `LOT_INTAKE`, `BILL`, plus any later events |
| F5-2 | Spoilage report | `GET /reports/spoilage/1` (after F2-1 to F2-3) | Safe range 4 to 8, exposure 48, level CRITICAL, out-of-range readings and alerts listed |
| F5-3 | Settlement report | `GET /reports/settlement/1` | Lots, bills, payments, gate passes and balance |
| F5-4 | Verify (owner) | Login `owner1`, `GET /events/verify` | `{ "valid": true, "count": N }` |
| F5-5 | Verify (clerk) | Login `clerk1`, `GET /events/verify` | `403` |
| F5-6 | Append-only | In DB Browser for SQLite, try to edit or delete a row in `events` | Refused: `events are append-only` |
| F5-7 | Tamper detection | Stop the server, in DB Browser run `DROP TRIGGER events_no_update;` then change one event's `payload`, then start the server and call verify | `{ "valid": false, "broken_at": <that id> }`. Run `npm run seed` afterwards to restore |
| F5-8 | Not found | `GET /lots/999/history` | `404 Lot not found` |

### 16.6 End-to-end walkthrough (about 10 minutes)

1. `npm run seed`, `npm run dev`.
2. Login as `clerk1`.
3. `GET /chambers` to see free space.
4. `POST /lots` to add a lot of 20 crates (test F1-5).
5. Add readings for chamber 1 at 9, 8 and 7 days ago with 6, 12, 12 °C (F2-1 to F2-3). Check `GET /lots/1/exposure` shows CRITICAL.
6. Try to withdraw 50 crates from lot 1 (F3-3): blocked, minimum payment 10,000.
7. Record the 10,000 payment (F3-4), issue again (F3-5): allowed.
8. `GET /lots/1/history` shows the full story in order.
9. Login as `owner1`, `GET /events/verify` returns `valid: true`.
10. Login as `trader1`, `GET /traders/1/balance` and `GET /reports/settlement/1` work, `GET /reports/settlement/2` returns 403.

### 16.7 Final checks before submission

- [ ] Clone the repository into a **new empty folder** and follow Section 3 exactly. It must start without any guessing.
- [ ] `npm run seed` runs without errors and prints the sample logins.
- [ ] `GET /api/health` returns `{ "ok": true }`.
- [ ] All test cases in 16.5 pass, with screenshots saved as evidence.
- [ ] The frontend connects and the main flows (login, intake, readings, Gate Pass, reports) work.

---

## 17. Troubleshooting

| Problem | Fix |
|---|---|
| `npm install` fails on `better-sqlite3` | Use Node.js LTS (20 or 22). Delete `node_modules` and `package-lock.json`, then run `npm install` again |
| `Cannot find module ...` | A package or file is missing. Run `npm install`, and check file names and folders match Section 7 |
| `Port 5000 already in use` | Set `PORT=5001` in `.env` (and tell the frontend developer), or close the other program |
| Frontend shows a CORS error | Make sure the backend is running and `app.use(cors())` is before the routes in `app.js` |
| Every request returns `401` | Token missing or expired. Log in again and send `Authorization: Bearer <token>` |
| Login always fails or `secretOrPrivateKey must have a value` | `.env` is missing or `JWT_SECRET` is empty. Create `.env` from `.env.example` |
| Data looks wrong after many tests | Stop the server, run `npm run seed`, start again |
| `events are append-only` error | Correct behavior. History cannot be edited or deleted. Use `npm run seed` for a clean restart |
| CSV upload says no file | In Postman: Body, form-data, key `file`, type File (not Text) |
| All CSV rows rejected as `Unknown chamber` | Header names are wrong. Use exactly `chamber_id,recorded_at,temperature` |
| Readings rejected as `Older than the latest...` | Put CSV rows oldest first, and do not enter a time earlier than the last saved reading |
| `500 Server error` | Check the terminal running the server; the real error is printed there |

---

## 18. Git workflow and release

```bash
git add .
git commit -m "Clear message, for example: Fix CSV duplicate row check"
git push
```

Rules:
- Never commit `.env`, `node_modules` or `*.db` (they are in `.gitignore`).
- Do not rename endpoints or database columns without telling the frontend, design and QA team members.
- **Feature freeze: 1 December, 12:00 noon.** After that, fix only critical or blocking bugs.
- Create the release version after the freeze:

```bash
git tag v1.0
git push --tags
```

- Make sure the README, schema and seed data match the released build.

---

## 19. Known limitations

These are accepted for the prototype level of this project:

- Runs as a single server with a single SQLite file; no clustering.
- Sample passwords and the sample crop temperature ranges are for demonstration only.
- Exposure uses the time between readings (capped at 24 hours), not continuous sensor data.
- A non-existent `trader_id` in `POST /lots`, `POST /bills` or `POST /payments` is stopped by the database foreign key and returns a generic `500` instead of a detailed `400` message.
- Unpaid bill (U) is calculated per trader across all lots, not per lot.
- No password change, user management or token refresh endpoints. Users are created by the seed script.
- Billing calculations (flat/slab rates, late penalty) and PDF/CSV export are done in the frontend; the backend only stores bills and serves report data.

---

## Team

| Member | Role |
|---|---|
| Narmeen Fatima | Project Manager |
| Usaid Rauf | Backend Developer |
| Amna Siddiqui | Frontend Developer |
| Faiza Ilyas | UI/UX Designer |
| Faique Mustafa | Tester / QA Lead |

Course: Software Construction (Project-Based Learning), Instructor: Snr. Lecturer Fawad Khan.
