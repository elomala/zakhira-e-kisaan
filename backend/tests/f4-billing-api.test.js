const { createContext } = require('./helpers');

let ctx;
beforeEach(() => { ctx = createContext(); });
afterEach(() => ctx.close());

// F4: the bill amount is calculated in the frontend (see frontend/tests/rates.test.js).
// The backend only stores it and counts it in U. These tests cover that storing side.

describe('F4 - storing bills', () => {
  test('a valid bill is stored with its breakdown and returns an id', async () => {
    const breakdown = { rate_type: 'flat', storage: 50000, late_penalty: 10000 };
    const res = await ctx.api('clerk').post('/bills', { trader_id: 1, lot_id: 1, amount: 60000, breakdown });
    expect(res.status).toBe(201);
    expect(res.body.id).toBe(2); // seed already has bill 1
    const row = ctx.db.prepare('SELECT * FROM bills WHERE id = 2').get();
    expect(row).toMatchObject({ trader_id: 1, lot_id: 1, amount: 60000 });
    expect(JSON.parse(row.breakdown)).toEqual(breakdown);
  });

  test('bill writes a BILL event into the lot history', async () => {
    await ctx.api('clerk').post('/bills', { trader_id: 1, lot_id: 1, amount: 1200, breakdown: { a: 1 } });
    const ev = ctx.db.prepare("SELECT * FROM events WHERE event_type = 'BILL' AND lot_id = 1 ORDER BY id DESC").get();
    expect(JSON.parse(ev.payload)).toMatchObject({ trader_id: 1, amount: 1200, bill_id: 2 });
  });

  test('a new bill increases billed and unpaid', async () => {
    await ctx.api('clerk').post('/bills', { trader_id: 1, lot_id: 1, amount: 1200 });
    const b = (await ctx.api('clerk').get('/traders/1/balance')).body;
    expect(b).toMatchObject({ billed: 61200, unpaid: 61200 });
  });

  test('lot_id and breakdown are optional', async () => {
    const res = await ctx.api('clerk').post('/bills', { trader_id: 1, amount: 100 });
    expect(res.status).toBe(201);
    expect(ctx.db.prepare('SELECT lot_id, breakdown FROM bills WHERE id = ?').get(res.body.id)).toEqual({ lot_id: null, breakdown: '{}' });
  });

  test('decimal amounts are kept exactly (1234.56)', async () => {
    await ctx.api('clerk').post('/bills', { trader_id: 2, amount: 1234.56 });
    expect((await ctx.api('clerk').get('/traders/2/balance')).body.billed).toBe(1234.56);
  });

  test.each([[0], [-1], ['abc'], [null], [undefined]])('bill amount %p -> 400', async (amount) => {
    const res = await ctx.api('clerk').post('/bills', { trader_id: 1, amount });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('trader_id and an amount above 0 are required');
  });

  test('bill without trader_id -> 400', async () => {
    expect((await ctx.api('clerk').post('/bills', { amount: 100 })).status).toBe(400);
  });

  test('owner may save bills, trader may not', async () => {
    expect((await ctx.api('owner').post('/bills', { trader_id: 1, amount: 100 })).status).toBe(201);
    expect((await ctx.api('trader').post('/bills', { trader_id: 1, amount: 100 })).status).toBe(403);
  });

  test('a rejected bill creates no row and no event', async () => {
    const e = ctx.db.prepare('SELECT COUNT(*) c FROM events').get().c;
    await ctx.api('clerk').post('/bills', { trader_id: 1, amount: -5 });
    expect(ctx.db.prepare('SELECT COUNT(*) c FROM bills').get().c).toBe(1);
    expect(ctx.db.prepare('SELECT COUNT(*) c FROM events').get().c).toBe(e);
  });
});

describe('F4 - bill and payment together', () => {
  test('bill 10000, pay 4000 -> unpaid goes 60000 -> 70000 -> 66000', async () => {
    await ctx.api('clerk').post('/bills', { trader_id: 1, lot_id: 1, amount: 10000 });
    const pay = await ctx.api('clerk').post('/payments', { trader_id: 1, lot_id: 1, amount: 4000 });
    expect(pay.body.balance).toEqual({ billed: 70000, paid: 4000, unpaid: 66000, stock_value: 100000 });
  });
});
