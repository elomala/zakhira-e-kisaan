# 🌾 Zakhira-e-Kisaan

**A cold-storage management system for fruit and vegetable stores.**
It controls chamber space, watches temperature exposure, blocks Gate Passes when a trader owes more than their stock is worth, and keeps a permanent, tamper-evident history of everything that happens to a lot.

Software Construction Project-Based Learning · BESE-30ABC · Fall 2026

---

## Contents

1. [Features](#1-features)
2. [Tech stack](#2-tech-stack)
3. [Quick start](#3-quick-start)
4. [Sample logins and data](#4-sample-logins-and-data)
5. [Using the app](#5-using-the-app)
6. [Project structure](#6-project-structure)
7. [Testing](#7-testing)
8. [Documentation](#8-documentation)
9. [Troubleshooting](#9-troubleshooting)
10. [Known limitations](#10-known-limitations)
11. [Team](#11-team)

---

## 1. Features

| | Feature | What it does |
|---|---|---|
| **F1** | Crate intake and chamber allocation | Records a trader's crates and places them only in a chamber that accepts the crop and has enough free space. Rejects invalid allocations. |
| **F2** | Temperature logging and exposure alerts | Accepts manual readings and CSV uploads, adds up the hours a lot spends outside its safe range, and raises **NORMAL / WARNING (50%) / CRITICAL (100%)** alerts. Bad CSV rows are rejected with reasons. |
| **F3** | Payments, withdrawals and Gate Pass | Compares the trader's unpaid bill (U) with the value of the stock left (V). **If U > V the Gate Pass is blocked** and the minimum payment is shown. Only the owner can override, with a written reason. |
| **F4** | Storage billing engine | Calculates flat or slab storage charges and late-pickup penalties, with a clear charge breakdown. |
| **F5** | Permanent lot history and reports | Every event is saved and can never be edited or deleted. Each event is hash-chained to the previous one so tampering is detectable. Spoilage and settlement reports, with PDF and CSV export. |

**Roles:** `clerk` (daily operations), `owner` (everything, plus overrides and integrity checks), `trader` (can view only their own lots, balance and reports).

---

## 2. Tech stack

| Layer | Technology |
|---|---|
| Frontend | React 19, Vite, React Router, Tailwind CSS, Axios |
| Backend | Node.js (LTS 20 or 22), Express 5, JWT login |
| Database | SQLite (`better-sqlite3`) |
| Testing | Jest and Supertest (API), Node test runner (billing rules) |

---

## 3. Quick start

You need **Node.js 20 or 22** and **Git**.

### Step 1: Get the code

```bash
git clone https://github.com/elomala/zakhira-e-kisaan.git
cd zakhira-e-kisaan
```

### Step 2: Start the backend

```bash
cd backend
npm install
cp .env.example .env          # Windows: copy .env.example .env
npm run seed                  # creates the database with sample data
npm start                     # or: npm run dev (auto-restart)
```

Check it works: open <http://localhost:5000/api/health>. You should see `{ "ok": true }`.

Settings in `backend/.env`:

| Variable | Required | Meaning |
|---|---|---|
| `JWT_SECRET` | **Yes** | Any long random text, used to sign login tokens |
| `PORT` | No (5000) | Port the backend listens on |
| `DB_FILE` | No | Database file path (default `backend/zakhira.db`) |

### Step 3: Start the frontend

Open a **second terminal**:

```bash
cd frontend
npm install
```

Create a file named `.env` inside `frontend/` containing:

```
VITE_API_URL=http://localhost:5000/api
```

Then run:

```bash
npm run dev
```

Open the address Vite prints (usually <http://localhost:5173>) and log in with one of the accounts below.

> ⚠️ `npm run seed` **deletes the old database** and rebuilds it. Use it any time you want a clean start.

---

## 4. Sample logins and data

| Username | Password | Role |
|---|---|---|
| `clerk1` | `clerk123` | Clerk |
| `owner1` | `owner123` | Owner |
| `trader1` | `trader123` | Trader (Ali Traders) |

| Crop | Safe range | Tolerance |
|---|---|---|
| Potato | 4 to 8 °C | 48 hours |
| Apple | 0 to 4 °C | 36 hours |
| Kinnow | 4 to 8 °C | 24 hours |

| Chamber | Capacity | Accepts |
|---|---|---|
| Chamber A | 500 crates | Potato, Kinnow |
| Chamber B | 300 crates | Apple |
| Chamber C | 400 crates | Potato, Apple, Kinnow |

**Sample lot:** Ali Traders, 100 crates of Potato in Chamber A, value Rs 100,000, with a Rs 60,000 unpaid bill. This lets you demonstrate a blocked Gate Pass straight away.

**Billing rates:** Potato flat Rs 600 per crate · Kinnow flat Rs 450 per crate · Apple monthly slabs per crate (months 1 to 3 Rs 45, month 4 onward Rs 60). Late pickup per crate per day: Potato Rs 5, Apple Rs 6, Kinnow Rs 4.

---

## 5. Using the app

| Screen | Who | What to do |
|---|---|---|
| **Login** | Everyone | Sign in with a username and password. |
| **Dashboard** | Everyone | Overview of lots, chambers and alerts. |
| **Crate Intake** | Clerk, owner | Choose trader, crop, crates and declared value, then pick a compatible chamber. |
| **Temperature Log** | Clerk, owner | Enter a reading by hand or upload a CSV (`chamber_id,recorded_at,temperature`, oldest row first). |
| **Billing** | Clerk, owner | Choose a lot, crates and pickup date, review the charge breakdown, and save the bill. |
| **Gate Pass** | Clerk, owner | Check or issue a withdrawal. If blocked, record a payment for the minimum amount shown, or ask the owner to override. |
| **History and reports** | Everyone (traders see own only) | View the lot history, spoilage and settlement reports, and export PDF or CSV. |

**Quick demo (2 minutes):**
1. Log in as `clerk1`, open **Gate Pass**, and try to release 50 crates of lot 1. It is **blocked** and asks for a minimum payment of **Rs 10,000**.
2. Record a Rs 10,000 payment and try again. The pass is **issued**.
3. Open **History** to see every step recorded in order.

---

## 6. Project structure

```
zakhira-e-kisaan/
├── README.md              this file
├── TESTING.md             QA and testing guide
├── backend/
│   ├── README.md          full API reference and feature rules
│   ├── API.md             endpoint table
│   ├── .env.example
│   ├── src/
│   │   ├── server.js, app.js, db.js, schema.sql, seed.js
│   │   ├── middleware/    login and role checks
│   │   ├── services/      events, exposure (F2), gate pass (F3)
│   │   └── routes/        auth, lots, readings, billing, gatepass, reports
│   └── tests/             automated API tests and CSV samples
└── frontend/
    ├── src/
    │   ├── pages/         Login, Dashboard, CrateIntake, TemperatureLog,
    │   │                  Billing, GatePass, History
    │   ├── components/    Layout, ProtectedRoute, PageHeader
    │   ├── config/rates.js   billing rates and calculation (F4)
    │   ├── context/       login state
    │   └── api/client.js  Axios setup
    └── tests/             billing unit tests
```

---

## 7. Testing

```bash
# Backend API tests (246 tests)
cd backend && npm test

# Known-defect tests (failures here are real bugs)
cd backend && npm run test:defects

# Billing rules (24 tests)
cd frontend && npm test
```

The full test plan, manual checklist, sample CSV files and defect list are in **[TESTING.md](TESTING.md)**.

---

## 8. Documentation

| Document | Contents |
|---|---|
| [`backend/README.md`](backend/README.md) | Run guide, roles, feature rules, every API request and response, event format, test cases |
| [`backend/API.md`](backend/API.md) | Short endpoint table |
| [`TESTING.md`](TESTING.md) | QA guide and manual test checklist |

---

## 9. Troubleshooting

| Problem | Fix |
|---|---|
| `npm install` fails on `better-sqlite3` | Use Node.js 20 or 22, delete `node_modules` and `package-lock.json`, reinstall. |
| Every request fails or says `401` | Log in again. The token may have expired (8 hours). |
| `secretOrPrivateKey must have a value` | `backend/.env` is missing or `JWT_SECRET` is empty. |
| Frontend shows network errors or calls `undefined/...` | Create `frontend/.env` with `VITE_API_URL=http://localhost:5000/api` and restart `npm run dev`. |
| Port 5000 already in use | Set `PORT=5001` in `backend/.env` and update `VITE_API_URL` to match. |
| Data looks messy after testing | Stop the backend, run `npm run seed`, start it again. |
| CSV rows rejected | The header must be exactly `chamber_id,recorded_at,temperature` and rows must be oldest first. |

---

## 10. Known limitations

- The unpaid bill (U) is calculated per trader, not per lot.
- Billing is calculated in the frontend. The backend stores the bill but does not recalculate it.
- A non-existent `trader_id` in lot, bill or payment requests returns a generic server error instead of a clear message.
- Exposure uses the time between readings (capped at 24 hours), not continuous sensor data.
- Users exist only through the seed script. Passwords and crop ranges are sample values for demonstration.

---

## 11. Team

| Member | Role |
|---|---|
| Narmeen Fatima | Project Manager |
| Usaid Rauf | Backend Developer |
| Amna Siddiqui | Frontend Developer |
| Faiza Ilyas | UI/UX Designer |
| Faique Mustafa | Tester / QA Lead |
