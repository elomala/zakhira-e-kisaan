PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS traders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  phone TEXT
);

-- role is one of: clerk, owner, trader. A trader user is linked to a trader row.
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('clerk','owner','trader')),
  trader_id INTEGER REFERENCES traders(id)
);

-- Each crop has a safe temperature range and how many hours outside it is tolerated.
CREATE TABLE IF NOT EXISTS crops (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  min_temp REAL NOT NULL,
  max_temp REAL NOT NULL,
  tolerance_hours REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS chambers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  capacity_crates INTEGER NOT NULL
);

-- Which crops each chamber accepts.
CREATE TABLE IF NOT EXISTS chamber_crops (
  chamber_id INTEGER NOT NULL REFERENCES chambers(id),
  crop_id INTEGER NOT NULL REFERENCES crops(id),
  PRIMARY KEY (chamber_id, crop_id)
);

-- A lot = one batch of crates a trader stored. declared_value is the total value in PKR.
CREATE TABLE IF NOT EXISTS lots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  trader_id INTEGER NOT NULL REFERENCES traders(id),
  crop_id INTEGER NOT NULL REFERENCES crops(id),
  chamber_id INTEGER NOT NULL REFERENCES chambers(id),
  crates_in INTEGER NOT NULL,
  crates_remaining INTEGER NOT NULL,
  declared_value REAL NOT NULL,
  intake_at TEXT NOT NULL,
  season_end_date TEXT,
  exposure_hours REAL NOT NULL DEFAULT 0,
  alert_level TEXT NOT NULL DEFAULT 'NORMAL'
);

CREATE TABLE IF NOT EXISTS readings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  chamber_id INTEGER NOT NULL REFERENCES chambers(id),
  recorded_at TEXT NOT NULL,
  temperature REAL NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('MANUAL','CSV')),
  UNIQUE (chamber_id, recorded_at)
);

-- Bills are created from Amna's F4 billing screen. breakdown is JSON text.
CREATE TABLE IF NOT EXISTS bills (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  trader_id INTEGER NOT NULL REFERENCES traders(id),
  lot_id INTEGER REFERENCES lots(id),
  amount REAL NOT NULL,
  breakdown TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  trader_id INTEGER NOT NULL REFERENCES traders(id),
  lot_id INTEGER REFERENCES lots(id),
  amount REAL NOT NULL CHECK (amount > 0),
  method TEXT,
  recorded_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS gate_passes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  lot_id INTEGER NOT NULL REFERENCES lots(id),
  crates INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('ALLOWED','BLOCKED')),
  unpaid_bill REAL NOT NULL,
  remaining_value REAL NOT NULL,
  min_payment REAL NOT NULL,
  override_reason TEXT,
  issued_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL
);

-- F5: permanent history. Each row stores the hash of the previous row (a chain),
-- so any edit is detectable. The triggers below also forbid UPDATE and DELETE.
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  lot_id INTEGER REFERENCES lots(id),
  event_type TEXT NOT NULL,
  payload TEXT NOT NULL,
  created_by INTEGER,
  created_at TEXT NOT NULL,
  prev_hash TEXT NOT NULL,
  hash TEXT NOT NULL
);

CREATE TRIGGER IF NOT EXISTS events_no_update BEFORE UPDATE ON events
BEGIN SELECT RAISE(ABORT, 'events are append-only'); END;

CREATE TRIGGER IF NOT EXISTS events_no_delete BEFORE DELETE ON events
BEGIN SELECT RAISE(ABORT, 'events are append-only'); END;