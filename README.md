# 🌾 Zakhira-e-Kisaan

**A cold-storage management system for fruit and vegetable stores.**

It manages chamber capacity, crate intake, temperature exposure, billing, payments, Gate Passes, and a permanent history of lot activity.

Software Construction Project-Based Learning · BESE-30ABC · Fall 2026

---

## 1. Features

| | Feature | What it does |
|---|---|---|
| **F1** | Crate intake and chamber allocation | Records a trader's crates and assigns them to a compatible chamber with enough free capacity. |
| **F2** | Temperature logging and exposure alerts | Supports manual readings and CSV uploads, tracks time outside crop-safe ranges, and raises NORMAL, WARNING (50%), or CRITICAL (100%) alerts. |
| **F3** | Payments, withdrawals and Gate Pass | Compares a trader's unpaid bill (U) with the value of stock remaining after a withdrawal (V). A pass is blocked when U > V. Only the owner can override a block, with a reason. |
| **F4** | Storage billing engine | Calculates storage charges and late-pickup penalties using crop-specific flat or slab rates. The backend calculates the final bill; the frontend shows a preview. |
| **F5** | History and reports | Keeps an append-only, hash-chained event history and provides spoilage and settlement reports with PDF and CSV export. |

**Roles:** `clerk` handles daily operations; `owner` has full access, including Gate Pass overrides and history-integrity checks; `trader` can view their own lots, balances, and reports.

---

## 2. Tech stack

| Layer | Technology |
|---|---|
| Frontend | React 19, Vite, React Router, Tailwind CSS, Axios |
| Backend | Node.js, Express 5, JWT authentication |
| Database | SQLite (`better-sqlite3`) |

Use **Node.js 20.19+ or 22.12+** to support the current Vite version.

---

## 3. Quick start

You need **Node.js** and **Git**.

### Step 1: Get the code

```bash
git clone https://github.com/elomala/zakhira-e-kisaan.git
cd zakhira-e-kisaan
```

### Step 2: Set up and start the backend

```bash
cd backend
npm install
```

Create `backend/.env` using `.env.example` as a guide. At minimum, set a `JWT_SECRET`:

```env
PORT=5000
JWT_SECRET=your_long_random_secret
```

For a fresh development database, run:

```bash
npm run seed
```

Then start the API:

```bash
npm start
```

For development with automatic restarts, use `npm run dev`.

Check the backend at <http://localhost:5000/api/health>. A working server returns:

```json
{ "ok": true }
```

### Step 3: Set up and start the frontend

Open a **second terminal** from the project root:

```bash
cd frontend
npm install
```

Create `frontend/.env`:

```env
VITE_API_URL=http://localhost:5000/api
```

Start Vite:

```bash
npm run dev
```

Open the local address shown in the terminal (usually <http://localhost:5173>).

> **Warning:** `npm run seed` deletes the existing database and recreates it with sample data. Do not run it when you need to keep your current data.

---

## 4. Sample logins and data

The seed script creates these demonstration accounts:

| Username | Password | Role |
|---|---|---|
| `clerk1` | `clerk123` | Clerk |
| `owner1` | `owner123` | Owner |
| `trader1` | `trader123` | Trader (Ali Traders) |

### Sample crops

| Crop | Safe temperature range | Exposure tolerance |
|---|---|---:|
| Potato | 4–8 °C | 48 hours |
| Apple | 0–4 °C | 36 hours |
| Kinnow | 4–8 °C | 24 hours |

### Sample chambers

| Chamber | Capacity | Accepted crops |
|---|---:|---|
| Chamber A | 500 crates | Potato, Kinnow |
| Chamber B | 300 crates | Apple |
| Chamber C | 400 crates | Potato, Apple, Kinnow |

The seed data also creates two traders and a sample lot for Ali Traders: 100 crates of Potato in Chamber A, declared value Rs 100,000, with an unpaid sample bill of Rs 60,000. This allows you to demonstrate the Gate Pass restriction.

### Billing rates

| Crop | Storage charge | Late-pickup penalty |
|---|---|---:|
| Potato | Rs 600 per crate per season | Rs 5 per crate/day |
| Apple | Rs 45 per crate/month for months 1–3; Rs 60 from month 4 onward | Rs 6 per crate/day |
| Kinnow | Rs 450 per crate per season | Rs 4 per crate/day |

Apple storage is charged up to the season end date when pickup occurs after the season. Late penalties apply for days after the season end date.

---

## 5. Using the app

| Screen | Access | Purpose |
|---|---|---|
| **Login** | Everyone | Sign in with a username and password. |
| **Dashboard** | Everyone | View storage, chamber information, balances, and alerts. |
| **Crate Intake** | Clerk, owner | Register a trader's crates and allocate a compatible chamber. |
| **Temperature Log** | Clerk, owner | Enter readings manually or upload a CSV file. |
| **Billing** | Clerk, owner | Select a lot and crate quantity, choose a pickup date, preview the charges, and save the bill. |
| **Gate Pass** | Clerk, owner | Check and issue withdrawals, record payments, or request an owner override. |
| **History and Reports** | Everyone; traders see their own data | Review lot events, spoilage and settlement reports, and export reports as PDF or CSV. |

### Quick Gate Pass demonstration

1. Log in as `clerk1` and open **Gate Pass**.
2. Try to release 50 crates from sample lot 1. The request is blocked because the unpaid bill (Rs 60,000) is greater than the remaining stock value (Rs 50,000).
3. The system shows a minimum payment of **Rs 10,000**.
4. Record the payment and check the Gate Pass again. The withdrawal can now proceed.
5. Open **History** to review the recorded events.

---

## 6. Project structure

```text
zakhira-e-kisaan/
├── README.md
├── backend/
│   ├── .env.example
│   ├── API.md
│   ├── README.md
│   └── src/
│       ├── app.js, server.js, db.js, schema.sql, seed.js
│       ├── middleware/       authentication and role checks
│       ├── services/         billing, exposure, Gate Pass and event history
│       └── routes/           auth, lots, readings, billing, Gate Pass and reports
└── frontend/
    └── src/
        ├── pages/            Login, Dashboard, Crate Intake, Temperature Log,
        │                     Billing, Gate Pass and History
        ├── components/
        ├── config/           frontend billing preview rates
        ├── context/          authentication state
        └── api/              Axios client configuration
```

---

## 7. Testing and quality checks

The current package scripts provide frontend build and lint checks; automated test scripts are not defined in the current `package.json` files.

```bash
# Frontend production build
cd frontend
npm run build

# Frontend lint check
npm run lint
```

For API and workflow checks, use **Thunder Client** or **Postman** with the endpoints listed in [`backend/API.md`](backend/API.md). Test at least:

- Login and role-based access.
- Valid and invalid crate intake, including chamber compatibility and capacity.
- Manual temperature readings and CSV uploads.
- Bill calculation, partial payments, and overpayment rejection.
- Gate Pass blocking, payment and owner override.
- Lot history, reports, and owner-only event verification.

---

## 8. Further documentation

| Document | Contents |
|---|---|
| [`backend/README.md`](backend/README.md) | Backend setup, roles, feature behavior, and API details. |
| [`backend/API.md`](backend/API.md) | API endpoint reference, access roles, request bodies, and responses. |

---

## 9. Troubleshooting and known limitations

| Problem | What to check |
|---|---|
| `npm install` fails on `better-sqlite3` | Use a supported Node.js version (20.19+ or 22.12+), then retry installation. |
| Frontend shows network errors | Make sure the backend is running and `VITE_API_URL` is set correctly in `frontend/.env`. Restart Vite after changing the file. |
| `401` responses | Log in again; the token may be missing or expired. |
| `secretOrPrivateKey must have a value` | Check that `backend/.env` exists and `JWT_SECRET` is set. |
| Port 5000 is already in use | Change `PORT` in `backend/.env` and update `VITE_API_URL` to use the same port. |
| Sample data needs to be restored | Stop the backend and run `npm run seed`. This deletes the existing database. |

**Current limitations**

- Temperature exposure is estimated from the time between readings (capped at 24 hours); the system does not use continuous sensor data.
- The Gate Pass unpaid balance is calculated at trader level, not separately for each lot.
- User accounts are currently provided by the seed script; the app does not include a user-registration screen.
- Billing rates are maintained in the backend billing service and mirrored in the frontend for previews. Keep both rate configurations synchronized when rates change; the backend calculation is authoritative.

---

## 10. Team

| Member | Role |
|---|---|
| Narmeen Fatima | Project Manager |
| Usaid Rauf | Backend Developer |
| Amna Siddiqui | Frontend Developer |
| Faiza Ilyas | UI/UX Designer |
| Faique Mustafa | Tester / QA Lead |

---
