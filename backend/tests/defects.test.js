const { createContext } = require('./helpers');
let ctx;
beforeEach(() => { ctx = createContext(); });
afterEach(() => ctx.close());

// Each test states the CORRECT behaviour. A failing test = a real defect to report to the developer.
// Run alone with:  npm run test:defects

describe('DEFECT-01 unknown trader_id should give a clear 4xx message, not a server error', () => {
  test('POST /lots with trader_id 999', async () => {
    const r = await ctx.api('clerk').post('/lots', { trader_id: 999, crop_id: 1, chamber_id: 1, crates: 10, declared_value: 1000 });
    expect(r.status).toBeGreaterThanOrEqual(400); expect(r.status).toBeLessThan(500);
  });
  test('POST /bills with trader_id 999', async () => {
    const r = await ctx.api('clerk').post('/bills', { trader_id: 999, amount: 100 });
    expect(r.status).toBeGreaterThanOrEqual(400); expect(r.status).toBeLessThan(500);
  });
  test('POST /payments with trader_id 999', async () => {
    const r = await ctx.api('clerk').post('/payments', { trader_id: 999, amount: 100 });
    expect(r.status).toBeGreaterThanOrEqual(400); expect(r.status).toBeLessThan(500);
  });
});

describe('DEFECT-02 payment above the amount due should be rejected (UC-F4 A2) by the API', () => {
  test('trader 1 owes 60000; paying 70000 must be refused', async () => {
    const r = await ctx.api('clerk').post('/payments', { trader_id: 1, amount: 70000 });
    expect(r.status).toBe(400);
  });
});

describe('DEFECT-03 bill must belong to the trader who owns the lot', () => {
  test('bill for trader 2 against trader 1 lot 1 must be refused', async () => {
    const r = await ctx.api('clerk').post('/bills', { trader_id: 2, lot_id: 1, amount: 500 });
    expect(r.status).toBeGreaterThanOrEqual(400); expect(r.status).toBeLessThan(500);
  });
});

describe('DEFECT-04 backend trusts the bill amount (billing is calculated only in the frontend)', () => {
  test('amount that does not match its own breakdown total must be refused', async () => {
    const r = await ctx.api('clerk').post('/bills', { trader_id: 1, lot_id: 1, amount: 1, breakdown: { lines: [{ amount: 6000 }], total: 6000 } });
    expect(r.status).toBeGreaterThanOrEqual(400);
  });
});

describe('DEFECT-05 declared_value / amount must be numbers', () => {
  test('declared_value "5000" (text) is refused or stored as a number', async () => {
    const r = await ctx.api('clerk').post('/lots', { trader_id: 1, crop_id: 1, chamber_id: 1, crates: 1, declared_value: '5000' });
    if (r.status === 201) {
      const row = ctx.db.prepare('SELECT typeof(declared_value) t FROM lots WHERE id = ?').get(r.body.id);
      expect(['real', 'integer']).toContain(row.t);
    } else expect(r.status).toBe(400);
  });
});
