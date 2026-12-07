// Shared helpers for the automated API tests.
// Every test gets its OWN fresh database (seeded exactly like `npm run seed`),
// so tests never depend on each other and never touch your real zakhira.db.
const fs = require('fs');
const os = require('os');
const path = require('path');
const request = require('supertest');
const jwt = require('jsonwebtoken');

const SECRET = 'test-secret-for-automated-tests';
const HOUR = 3600000;
const DAY = 24 * HOUR;

// Same ids the seed script creates: clerk1 = 1, owner1 = 2, trader1 = 3 (Ali Traders = trader 1)
const USERS = {
  clerk: { id: 1, username: 'clerk1', role: 'clerk', trader_id: null },
  owner: { id: 2, username: 'owner1', role: 'owner', trader_id: null },
  trader: { id: 3, username: 'trader1', role: 'trader', trader_id: 1 },
};

// One fixed 'now' per test, so timestamps built a few milliseconds apart do not drift.
let NOW = Date.now();
const ago = (ms) => new Date(NOW - ms).toISOString();
const ahead = (ms) => new Date(NOW + ms).toISOString();

// Seeding hashes 3 passwords (slow), so seed once per test file and copy the file for each test.
let templateFile = null;
function makeTemplate() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zk-template-'));
  templateFile = path.join(dir, 'template.db');
  process.env.DB_FILE = templateFile;
  process.env.JWT_SECRET = SECRET;
  jest.resetModules();
  const spy = jest.spyOn(console, 'log').mockImplementation(() => {});
  require('../src/seed'); // builds the sample data, same as `npm run seed`
  spy.mockRestore();
  require('../src/db').close();
}

function createContext() {
  if (!templateFile) makeTemplate();
  NOW = Date.now();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zk-test-'));
  process.env.DB_FILE = path.join(dir, 'test.db');
  process.env.JWT_SECRET = SECRET;
  fs.copyFileSync(templateFile, process.env.DB_FILE);
  jest.resetModules();
  const db = require('../src/db');
  const app = require('../src/app');
  const { recordEvent } = require('../src/services/events');

  const tokens = {};
  for (const [role, u] of Object.entries(USERS)) tokens[role] = jwt.sign(u, SECRET, { expiresIn: '1h' });

  // api('clerk').post('/lots', {...}) ; api(null) = not logged in
  const api = (role) => {
    const auth = (r) => (role ? r.set('Authorization', 'Bearer ' + tokens[role]) : r);
    return {
      get: (p) => auth(request(app).get('/api' + p)),
      post: (p, body) => auth(request(app).post('/api' + p)).send(body),
      raw: (method, p) => auth(request(app)[method]('/api' + p)),
    };
  };

  // Insert a lot straight into the DB (lets tests back-date intake_at, which the API cannot do)
  const insertLot = ({ trader_id = 1, crop_id = 1, chamber_id = 1, crates = 100, value = 100000, intakeAgoMs = 10 * DAY, remaining } = {}) => {
    const info = db.prepare(
      'INSERT INTO lots (trader_id, crop_id, chamber_id, crates_in, crates_remaining, declared_value, intake_at) VALUES (?,?,?,?,?,?,?)'
    ).run(trader_id, crop_id, chamber_id, crates, remaining ?? crates, value, ago(intakeAgoMs));
    recordEvent(info.lastInsertRowid, 'LOT_INTAKE', { trader_id, crop_id, chamber_id, crates, declared_value: value }, 1);
    return Number(info.lastInsertRowid);
  };

  const close = () => {
    try { db.close(); } catch (e) { /* already closed */ }
    fs.rmSync(dir, { recursive: true, force: true });
  };

  return { app, db, api, insertLot, close, tokens };
}

// Post a manual reading: reading(ctx, chamberId, agoMs, temperature)
const reading = (ctx, chamber_id, agoMs, temperature) =>
  ctx.api('clerk').post('/readings', { chamber_id, recorded_at: ago(agoMs), temperature });

module.exports = { createContext, SECRET, USERS, HOUR, DAY, ago, ahead, reading };
