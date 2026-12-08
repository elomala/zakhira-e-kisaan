# Zakhira-e-Kisaan Backend API

**Base URL:** `http://localhost:5000/api`  
**Authentication:** Include `Authorization: Bearer <token>` on all protected routes.

---

## Health & Auth
| Method | Endpoint | Roles | Body / Query | Response |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/health` | Public | — | `{ "ok": true }` |
| `POST` | `/auth/login` | Public | `{ "username", "password" }` | `{ "token", "user": { "id", "username", "role", "trader_id" } }` |
| `GET` | `/auth/me` | Any | — | Decoded user object |

---

## F1: Crops, Traders, Chambers & Lots
| Method | Endpoint | Roles | Body / Query | Notes |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/crops` | Any | — | Lists all crops (`min_temp`, `max_temp`, `tolerance_hours`) |
| `GET` | `/traders` | `clerk`, `owner` | — | Lists all traders |
| `POST` | `/traders` | `clerk`, `owner` | `{ "name", "phone" }` | Returns `201` with created trader |
| `GET` | `/chambers` | Any | — | Includes `free_crates` and `crop_ids` |
| `GET` | `/chambers/compatible` | Any | `?crop_id=1&crates=80` | Chambers accepting the crop with enough free space |
| `POST` | `/lots` | `clerk`, `owner` | `{ "trader_id", "crop_id", "chamber_id", "crates", "declared_value", "season_end_date" }` | Enforces crop compatibility & capacity; logs `LOT_INTAKE` |
| `GET` | `/lots` | Any | — | Traders only see their own lots |
| `GET` | `/lots/:id` | Any | — | Traders get `403` on other traders' lots |

---

## F2: Temperature Readings & Exposure
| Method | Endpoint | Roles | Body / Query | Notes |
| :--- | :--- | :--- | :--- | :--- |
| `POST` | `/readings` | `clerk`, `owner` | `{ "chamber_id", "recorded_at", "temperature" }` | ISO timestamp; updates active lots' exposure & alert levels |
| `POST` | `/readings/csv` | `clerk`, `owner` | `multipart/form-data`, field `file` | CSV header: `chamber_id,recorded_at,temperature` (oldest first) |
| `GET` | `/readings` | `clerk`, `owner` | `?chamber_id=1` | Latest 100 readings for the chamber |
| `GET` | `/lots/:id/exposure` | Any | — | `{ "exposure_hours", "tolerance_hours", "percent", "level" }` |

---

## F3: Billing, Payments & Gate Pass
| Method | Endpoint | Roles | Body / Query | Notes |
| :--- | :--- | :--- | :--- | :--- |
| `POST` | `/bills` | `clerk`, `owner` | `{"trader_id", "lot_id", "crates", "pickup_date"}` |Backend calculates and saves the bill|
| `POST` | `/payments` | `clerk`, `owner` | `{ "trader_id", "lot_id", "amount", "method" }` |Records payment; rejects overpayment|
| `GET` | `/traders/:id/balance` | Any | — | `{ "billed", "paid", "unpaid", "stock_value" }` |Returns billed, paid, unpaid and stock value|
| `POST` | `/gatepass/check` | `clerk`, `owner` | `{ "lot_id", "crates" }` | Read-only preview: `{ "allowed", "unpaid_bill", "remaining_value", "min_payment" }` |
| `POST` | `/gatepass/issue` | `clerk`, `owner` | `{ "lot_id", "crates", "override_reason" }` | Blocks (`403`) if `U > V`. `override_reason` (min 5 chars) requires `owner` |

---

## F5: History, Reports & Verification
| Method | Endpoint | Roles | Notes |
| :--- | :--- | :--- | :--- |
| `GET` | `/lots/:id/history` | Any | Lot details + chronological `events` array with SHA-256 `hash` |
| `GET` | `/reports/spoilage/:lotId` | Any | Safe range, exposure, `out_of_range_readings`, and `alerts` |
| `GET` | `/reports/settlement/:traderId` | Any | Trader's lots, bills, payments, gate passes, and `balance` |
| `GET` | `/events/verify` | `owner` | Verifies full SHA-256 hash chain: `{ "valid": true, "count": N }` |

---

## Agreed Event Types (`events.event_type`)
`LOT_INTAKE` · `READING` · `ALERT` · `BILL` · `PAYMENT` · `WITHDRAWAL` · `GATE_PASS_ALLOWED` · `GATE_PASS_BLOCKED` · `OWNER_OVERRIDE`